import { transaction } from '../database.mjs';
import { canGrantAccess } from '../members.mjs';
import { attendanceStats, evaluate, validatePolicy } from './grading.mjs';
import * as repo from './repository.mjs';

export class AcademicError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
function demand(condition, message, status) { if (!condition) throw new AcademicError(message, status); }
export function id(value) {
  const parsed = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  demand(Number.isSafeInteger(parsed) && parsed > 0, 'Mã bản ghi không hợp lệ.');
  return parsed;
}
function text(value, limit = 150) {
  demand(typeof value === 'string' && value.trim().length > 0 && value.trim().length <= limit, 'Nội dung bắt buộc hoặc quá dài.');
  return value.trim();
}
function date(value) {
  demand(typeof value === 'string' && /^20\d\d-\d\d-\d\d$/.test(value), 'Ngày không hợp lệ.');
  const parsed = new Date(value);
  demand(Number.isFinite(+parsed) && parsed.toISOString().slice(0, 10) === value, 'Ngày không hợp lệ.');
  return value;
}
function classDate(value, cls) {
  const result = date(value);
  demand(result >= cls.starts_on && result <= cls.ends_on, 'Ngày phải nằm trong năm giáo lý.');
  return result;
}
const isOffice = (user) => user.role === 'staff' || canGrantAccess(user);
const canReadClass = (user, cls) => isOffice(user) || repo.isAssigned(cls.id, user.email);
const canTeachClass = (user, cls) => canGrantAccess(user) || repo.isAssigned(cls.id, user.email);
const requireOffice = (user) => demand(isOffice(user), 'Bạn cần quyền ban hành chính.', 403);
const requireAdmin = (user) => demand(canGrantAccess(user), 'Bạn cần quyền quản trị.', 403);
const open = (cls) => demand(!cls.closed, 'Năm giáo lý đã khóa.', 409);
function classroom(user, classId, teach = false) {
  const cls = repo.classroom(id(classId));
  demand(cls, 'Không tìm thấy lớp.', 404);
  demand((teach ? canTeachClass : canReadClass)(user, cls), 'Bạn chưa được cấp quyền lớp này.', 403);
  return cls;
}
function audit(user, action, target, cls, detail) {
  repo.writeAudit(user.email, action, target, { year_id: cls?.year_id, classId: cls?.id, detail });
}
function versionMatches(sent, actual) {
  demand(Number.isSafeInteger(sent) && sent >= 0, 'Thiếu phiên bản bản ghi.');
  demand(sent === actual, 'Dữ liệu vừa được cập nhật ở phiên khác. Hãy tải lại và kiểm tra trước khi lưu.', 409);
}
function scorePoints(value, max) {
  const rounded = Math.round(value * 100);
  demand(typeof value === 'number' && Number.isFinite(value) && value >= 0 && rounded <= max && Math.abs(value * 100 - rounded) < 1e-8,
    `Điểm phải từ 0 đến ${max / 100} với tối đa hai chữ số thập phân.`);
  return rounded;
}

export function catalog(user, yearId) {
  const years = repo.listYears().filter((year) => isOffice(user) || repo.classesForYear(year.id).some((cls) => canReadClass(user, cls)));
  const selected = yearId ? years.find((year) => year.id === id(yearId)) : years.find(({ closed }) => !closed) || years[0];
  if (yearId) demand(selected, 'Năm học không khả dụng.', 404);
  return { years, selected: selected || null, classes: selected ? repo.classesForYear(selected.id).filter((cls) => canReadClass(user, cls)) : [],
    sectors: repo.listSectors(), admin: canGrantAccess(user), office: isOffice(user) };
}

export function classDetail(user, classId) {
  const cls = classroom(user, classId);
  const teaching = canTeachClass(user, cls);
  const policy = teaching ? repo.latestPolicy(cls.id) : null;
  const records = teaching ? repo.classRecords(cls.id) : { attendance: [], marks: [] };
  return { cls, roster: repo.enrollments(cls.id), sessions: repo.sessions(cls.id), assessments: teaching ? repo.assessments(cls.id) : [],
    teachers: repo.listAssignments(cls.id), directory: repo.listDirectory(cls.id), policy: policy ? { revision: policy.revision, definition: JSON.parse(policy.definition) } : null,
    ...records, permissions: { teach: teaching, office: isOffice(user), admin: canGrantAccess(user) } };
}

export function createCatalog(user, kind, input) {
  requireAdmin(user);
  return transaction(() => {
    const name = text(input.name);
    if (kind === 'sectors') {
      const code = text(input.code, 32);
      demand(/^[a-z][a-z0-9-]{1,31}$/.test(code), 'Mã ngành phải gồm chữ thường, số hoặc dấu gạch ngang.');
      repo.addSector(code, name);
      audit(user, 'sector.create', code);
      return { code };
    }
    if (kind === 'years') {
      const starts = date(input.starts_on), ends = date(input.ends_on);
      demand(starts <= ends && !repo.overlapsYear(starts, ends), 'Khoảng ngày năm giáo lý bị trùng hoặc không hợp lệ.', 409);
      const key = repo.addYear(name, starts, ends);
      audit(user, 'year.create', key, { year_id: key });
      return { id: key };
    }
    const year = repo.year(id(input.year_id));
    demand(year, 'Không tìm thấy năm giáo lý.', 404);
    open(year);
    const sector = text(input.sector_code, 32);
    demand(repo.hasSector(sector), 'Không tìm thấy ngành.', 404);
    const key = repo.addClass(year.id, sector, name);
    audit(user, 'class.create', key, { year_id: year.id, id: key });
    return { id: key };
  });
}

export function closeYear(user, yearId) {
  requireAdmin(user);
  return transaction(() => {
    const year = repo.year(id(yearId));
    demand(year, 'Không tìm thấy năm.', 404);
    open(year);
    repo.lockYear(year.id);
    audit(user, 'year.close', year.id, { year_id: year.id });
    return { ok: true };
  });
}

export function people(user, query) {
  requireOffice(user);
  const key = String(query || '').trim().toLocaleLowerCase('vi');
  return repo.listPeople().filter(({ name }) => name.toLocaleLowerCase('vi').includes(key)).slice(0, 150);
}
export function personHistory(user, personId) {
  const person = repo.person(id(personId));
  demand(person, 'Không tìm thấy hồ sơ.', 404);
  const history = repo.personEnrollments(person.id)
    .filter((row) => canReadClass(user, { id: row.class_id }));
  demand(isOffice(user) || history.length, 'Bạn chưa được cấp quyền hồ sơ này.', 403);
  return { person: { id: person.id, name: person.name, version: person.version }, history };
}

export function updatePerson(user, personId, input) {
  requireOffice(user);
  return transaction(() => {
    const person = personHistory(user, personId).person;
    versionMatches(input.version, person.version);
    const name = text(input.name);
    repo.renamePerson(person.id, name);
    audit(user, 'person.rename', person.id);
    return { ok: true };
  });
}

function enroll(user, cls, input) {
  requireOffice(user);
  const joined = classDate(input.joined_on, cls);
  const person = input.person_id == null ? null : repo.person(id(input.person_id));
  demand(input.person_id == null || person, 'Không tìm thấy hồ sơ.', 404);
  const name = person?.name || text(input.name);
  const personId = person?.id || repo.addPerson(name);
  const latest = repo.lastEnrollment(personId, cls.year_id);
  if (latest && !latest.ended_on) {
    demand(input.transfer === true && latest.class_id !== cls.id && joined > latest.joined_on, 'Hồ sơ đã có lớp trong năm này. Hãy chọn ngày chuyển lớp hợp lệ.', 409);
    demand(!repo.hasAttendanceFrom(latest.id, joined), 'Đã có điểm danh từ ngày chuyển lớp tại lớp cũ.', 409);
    repo.endEnrollment(latest.id, joined);
    audit(user, 'enrollment.transfer_out', latest.id, { id: latest.class_id, year_id: cls.year_id });
  } else if (latest) demand(joined >= latest.ended_on, 'Ngày ghi danh chồng lên lần học trước.', 409);
  const enrollmentId = repo.addEnrollment(personId, cls, name, joined);
  repo.notifyEnrollment(cls);
  audit(user, 'enrollment.create', enrollmentId, cls);
  return { id: enrollmentId, person_id: personId };
}

function session(user, cls, input) {
  requireOffice(user);
  const day = classDate(input.held_on, cls);
  const title = text(input.title, 1000);
  const notes = input.notes === undefined ? undefined : input.notes === '' ? '' : text(input.notes, 5000);
  const slot = input.slot;
  demand(Number.isInteger(slot) && slot >= 1 && slot <= 20 && ['planned', 'held', 'cancelled'].includes(input.state), 'Buổi hoặc trạng thái không hợp lệ.');
  if (input.id == null) {
    const key = repo.addSession(cls.id, day, slot, title, input.state, notes ?? '');
    audit(user, 'session.create', key, cls);
    return { id: key };
  }
  const previous = repo.findSession(id(input.id), cls.id);
  demand(previous, 'Không tìm thấy buổi.', 404);
  versionMatches(input.version, previous.version);
  if (day !== previous.held_on || input.state !== 'held') {
    demand(!repo.sessionHasAttendance(previous.id), 'Buổi đã có điểm danh. Hãy điều chỉnh các bản ghi trước khi đổi ngày hoặc hủy.', 409);
  }
  repo.editSession(previous.id, day, slot, title, input.state, notes ?? previous.notes);
  audit(user, 'session.update', previous.id, cls, { before: previous.state, after: input.state });
  return { id: previous.id };
}

function assessment(user, cls, input) {
  requireAdmin(user);
  const title = text(input.title), position = input.position, max = scorePoints(input.maximum, 10000);
  demand(Number.isInteger(position) && position >= 1 && position <= 40 && max > 0, 'Thứ tự hoặc thang điểm không hợp lệ.');
  if (input.id == null) {
    const key = repo.addAssessment(cls.id, title, position, max);
    audit(user, 'assessment.create', key, cls);
    return { id: key };
  }
  const previous = repo.findAssessment(id(input.id), cls.id);
  demand(previous, 'Không tìm thấy cột điểm.', 404);
  versionMatches(input.version, previous.version);
  demand(max === previous.max_points || !repo.assessmentHasMarks(previous.id), 'Cột đã có điểm nên cần giữ thang điểm.', 409);
  repo.editAssessment(previous.id, title, position, max);
  audit(user, 'assessment.update', previous.id, cls);
  return { id: previous.id };
}

function assignment(user, cls, input) {
  requireAdmin(user);
  const email = text(input.email, 254).toLowerCase();
  demand(typeof input.enabled === 'boolean', 'Thiếu trạng thái phân công.');
  if (input.enabled) {
    demand(repo.activeAccount(email), 'Tài khoản chưa được cấp hoặc đã khóa.', 404);
    repo.assign(cls.id, email);
  } else repo.unassign(cls.id, email);
  audit(user, input.enabled ? 'assignment.add' : 'assignment.remove', email, cls);
  return { ok: true };
}

function policy(user, cls, input) {
  requireAdmin(user);
  const previous = repo.latestPolicy(cls.id);
  versionMatches(input.version, previous?.revision || 0);
  let definition;
  try { definition = validatePolicy(input.definition, new Set(repo.assessments(cls.id).map(({ id }) => id))); }
  catch (error) { if (error instanceof TypeError) throw new AcademicError(error.message); throw error; }
  const revision = (previous?.revision || 0) + 1;
  repo.addPolicy(cls.id, revision, definition, user.email);
  audit(user, 'policy.publish', revision, cls);
  return { revision };
}

function recordBatch(user, cls, entries, attendance) {
  const table = attendance ? 'academic_attendance' : 'academic_marks';
  const key = attendance ? 'session_id' : 'assessment_id';
  demand(Array.isArray(entries) && entries.length >= 1 && entries.length <= 1000, 'Danh sách thay đổi không hợp lệ.');
  const enrolled = new Map(repo.enrollments(cls.id).map((row) => [row.id, row]));
  const targets = new Map((attendance ? repo.sessions(cls.id) : repo.assessments(cls.id)).map((row) => [row.id, row]));
  const unique = new Set();
  for (const entry of entries) {
    demand(entry && typeof entry === 'object', 'Ô dữ liệu không hợp lệ.');
    const enrollment = enrolled.get(id(entry.enrollment_id)), target = targets.get(id(entry[key]));
    demand(enrollment && target, 'Buổi, cột điểm hoặc ghi danh không thuộc lớp.', 404);
    const pair = `${target.id}/${enrollment.id}`;
    demand(!unique.has(pair), 'Một ô xuất hiện nhiều lần trong lượt lưu.');
    unique.add(pair);
    const previous = repo.cellChanges(table, key, cls.id, target.id, enrollment.id);
    versionMatches(entry.version, previous?.version || 0);
    if (attendance) {
      demand(target.state === 'held' && target.held_on >= enrollment.joined_on && (!enrollment.ended_on || target.held_on < enrollment.ended_on),
        'Thiếu nhi chưa thuộc lớp tại buổi đã diễn ra này.', 409);
      demand([null, 'present', 'late', 'absent'].includes(entry.status), 'Trạng thái điểm danh không hợp lệ.');
      const reason = entry.status === 'absent' ? text(entry.reason, 500) : '';
      repo.saveAttendance(cls.id, target.id, enrollment.id, entry.status, reason);
      audit(user, 'attendance.write', pair, cls, { before: previous?.status ?? null, after: entry.status });
    } else {
      const points = entry.points === null ? null : scorePoints(entry.points, target.max_points);
      repo.saveMark(cls.id, target.id, enrollment.id, points);
      audit(user, 'mark.write', pair, cls, { before: previous?.points ?? null, after: points });
    }
  }
  return { changed: entries.length };
}

function classSettings(user, cls, input) {
  requireAdmin(user);
  versionMatches(input.version, cls.version);
  const sector = text(input.sector_code, 32);
  demand(repo.hasSector(sector), 'Không tìm thấy ngành.', 404);
  repo.editClass(cls.id, sector, text(input.name));
  audit(user, 'class.update', cls.id, cls);
  return { ok: true };
}

const mutations = { enroll, sessions: session, assessments: assessment, teachers: assignment, policy, settings: classSettings };
export function changeClass(user, classId, action, input) {
  const records = action === 'attendance' || action === 'marks';
  return transaction(() => {
    const cls = classroom(user, classId, records);
    open(cls);
    if (records) return recordBatch(user, cls, input.entries, action === 'attendance');
    return mutations[action](user, cls, input);
  });
}

function byEnrollment(rows, key) {
  const grouped = new Map();
  for (const row of rows) {
    if (!grouped.has(row.enrollment_id)) grouped.set(row.enrollment_id, new Map());
    grouped.get(row.enrollment_id).set(row[key], row);
  }
  return grouped;
}

export function report(user, query) {
  const context = catalog(user, query.year);
  demand(context.selected, 'Chọn năm để lập báo cáo.', 404);
  let classes = context.classes.filter((cls) => canTeachClass(user, cls));
  if (query.class) {
    const cls = classroom(user, query.class, true);
    demand(cls.year_id === context.selected.id, 'Lớp không thuộc năm báo cáo.');
    classes = classes.filter(({ id }) => id === cls.id);
  }
  if (query.sector) classes = classes.filter(({ sector_code }) => sector_code === query.sector);
  demand(classes.length, 'Không có lớp trong phạm vi báo cáo.', 403);
  const person = query.person ? id(query.person) : null;
  const output = classes.map(({ id }) => {
    const data = classDetail(user, id);
    const attendance = byEnrollment(data.attendance, 'session_id');
    const marks = byEnrollment(data.marks, 'assessment_id');
    const roster = data.roster.filter(({ person_id }) => !person || person_id === person).map((row) => {
      const a = attendance.get(row.id) || new Map(), m = marks.get(row.id) || new Map();
      const counts = attendanceStats(row, data.sessions, a);
      return { ...row, ...counts, ...evaluate(data.policy?.definition, data.assessments, m, counts),
        markValues: data.assessments.map(({ id }) => { const value = m.get(id)?.points; return value == null ? null : value / 100; }),
        attendance: data.sessions.filter(({ id }) => a.get(id)?.status).map(({ id, held_on, slot }) => ({ held_on, slot, status: a.get(id).status, reason: a.get(id).reason })) };
    });
    return { cls: data.cls, assessments: data.assessments, roster, revision: data.policy?.revision || null };
  });
  if (person) demand(output.some(({ roster }) => roster.length), 'Không tìm thấy thiếu nhi trong phạm vi báo cáo.', 404);
  return { year: context.selected, classes: output.filter(({ roster }) => !person || roster.length) };
}

export function auditLog(user, yearId) {
  requireAdmin(user);
  const year = yearId ? id(yearId) : null;
  return repo.listAudit(year);
}
