import { all, get, run } from '../database.mjs';

const insertId = (sql, ...params) => Number(run(sql, ...params).lastInsertRowid);

export const year = (id) => get('SELECT * FROM academic_years WHERE id=?', id);
export const classroom = (id) => get(`SELECT c.*, y.name AS year_name,y.starts_on,y.ends_on,y.closed,s.name AS sector
  FROM academic_classes c JOIN academic_years y ON y.id=c.year_id JOIN academic_sectors s ON s.code=c.sector_code WHERE c.id=?`, id);
export const isAssigned = (id, email) => Boolean(get('SELECT 1 FROM academic_teachers WHERE class_id=? AND email=?', id, email));
export const classesForYear = (id) => all(`SELECT c.*,s.name AS sector FROM academic_classes c
  JOIN academic_sectors s ON s.code=c.sector_code WHERE c.year_id=? ORDER BY s.name,c.name`, id);
export const enrollments = (id) => all(`SELECT e.*,p.name,p.version AS person_version FROM academic_enrollments e
  JOIN academic_people p ON p.id=e.person_id WHERE e.class_id=? ORDER BY e.display_name,e.id`, id);
export const assessments = (id) => all('SELECT * FROM academic_assessments WHERE class_id=? ORDER BY position', id);
export const sessions = (id) => all('SELECT * FROM academic_sessions WHERE class_id=? ORDER BY held_on,slot', id);
export const listAssignments = (id) => all(`SELECT u.email,u.name FROM academic_teachers a JOIN users u USING(email)
  WHERE a.class_id=? ORDER BY u.name`, id);
export const listDirectory = (id) => all('SELECT name FROM academic_class_directory WHERE class_id=? ORDER BY position', id).map(({ name }) => name);
export const latestPolicy = (id) => get('SELECT * FROM academic_policies WHERE class_id=? ORDER BY revision DESC LIMIT 1', id);
export const listYears = () => all('SELECT * FROM academic_years ORDER BY starts_on DESC');
export const listSectors = () => all('SELECT * FROM academic_sectors ORDER BY name');
export const hasSector = (code) => get('SELECT 1 FROM academic_sectors WHERE code=?', code);
export const overlapsYear = (starts, ends) => get('SELECT 1 FROM academic_years WHERE starts_on<=? AND ends_on>=?', ends, starts);
export const addSector = (code, name) => run('INSERT INTO academic_sectors(code,name) VALUES(?,?)', code, name);
export const addYear = (name, starts, ends) => insertId('INSERT INTO academic_years(name,starts_on,ends_on) VALUES(?,?,?)', name, starts, ends);
export const addClass = (yearId, sector, name) => insertId('INSERT INTO academic_classes(year_id,sector_code,name) VALUES(?,?,?)', yearId, sector, name);
export const editClass = (id, sector, name) => run('UPDATE academic_classes SET sector_code=?,name=?,version=version+1 WHERE id=?', sector, name, id);
export const lockYear = (yearId) => run('UPDATE academic_years SET closed=1 WHERE id=?', yearId);
export const listPeople = () => all('SELECT id,name,version FROM academic_people ORDER BY name,id');
export const person = (personId) => get('SELECT id,name,version FROM academic_people WHERE id=?', personId);
export const personEnrollments = (personId) => all(`SELECT e.*,c.name AS class_name,y.name AS year_name FROM academic_enrollments e
  JOIN academic_classes c ON c.id=e.class_id JOIN academic_years y ON y.id=e.year_id WHERE e.person_id=? ORDER BY y.starts_on DESC,e.joined_on DESC`, personId);
export const renamePerson = (personId, name) => run('UPDATE academic_people SET name=?,version=version+1 WHERE id=?', name, personId);
export const addPerson = (name) => insertId('INSERT INTO academic_people(name) VALUES(?)', name);
export const lastEnrollment = (personId, yearId) => get(`SELECT * FROM academic_enrollments
  WHERE person_id=? AND year_id=? ORDER BY joined_on DESC,id DESC LIMIT 1`, personId, yearId);
export const endEnrollment = (enrollment, day) => run('UPDATE academic_enrollments SET ended_on=? WHERE id=?', day, enrollment);
export const addEnrollment = (personId, cls, name, joined) => insertId(`INSERT INTO academic_enrollments(person_id,class_id,year_id,display_name,joined_on) VALUES(?,?,?,?,?)`,
  personId, cls.id, cls.year_id, name, joined);
export const hasAttendanceFrom = (enrollment, day) => get(`SELECT 1 FROM academic_attendance a JOIN academic_sessions s ON s.id=a.session_id
  WHERE a.enrollment_id=? AND a.status IS NOT NULL AND s.held_on>=?`, enrollment, day);
export const findSession = (key, cls) => get('SELECT * FROM academic_sessions WHERE id=? AND class_id=?', key, cls);
export const sessionHasAttendance = (key) => get('SELECT 1 FROM academic_attendance WHERE session_id=? AND status IS NOT NULL', key);
export const addSession = (cls, day, slot, title, state, notes) => insertId('INSERT INTO academic_sessions(class_id,held_on,slot,title,state,notes) VALUES(?,?,?,?,?,?)', cls, day, slot, title, state, notes);
export const editSession = (key, day, slot, title, state, notes) => run('UPDATE academic_sessions SET held_on=?,slot=?,title=?,state=?,notes=?,version=version+1 WHERE id=?', day, slot, title, state, notes, key);
export const findAssessment = (key, cls) => get('SELECT * FROM academic_assessments WHERE id=? AND class_id=?', key, cls);
export const assessmentHasMarks = (key) => get('SELECT 1 FROM academic_marks WHERE assessment_id=? AND points IS NOT NULL', key);
export const addAssessment = (cls, title, position, max) => insertId('INSERT INTO academic_assessments(class_id,title,position,max_points) VALUES(?,?,?,?)', cls, title, position, max);
export const editAssessment = (key, title, position, max) => run('UPDATE academic_assessments SET title=?,position=?,max_points=?,version=version+1 WHERE id=?', title, position, max, key);
export const activeAccount = (email) => get('SELECT 1 FROM users WHERE email=? AND enabled=1', email);
export const assign = (cls, email) => run('INSERT INTO academic_teachers(class_id,email) VALUES(?,?) ON CONFLICT DO NOTHING', cls, email);
export const unassign = (cls, email) => run('DELETE FROM academic_teachers WHERE class_id=? AND email=?', cls, email);
export const addPolicy = (cls, revision, definition, email) => run('INSERT INTO academic_policies(class_id,revision,definition,actor) VALUES(?,?,?,?)', cls, revision, JSON.stringify(definition), email);
export const notifyEnrollment = (cls) => run(`INSERT INTO notices(email,message) SELECT a.email,? FROM academic_teachers a
  JOIN users u USING(email) WHERE a.class_id=? AND u.enabled=1`, `Lớp ${cls.name} · ${cls.year_name} có ghi danh mới.`, cls.id);

export function saveAttendance(cls, session, enrollment, status, reason) {
  run(`INSERT INTO academic_attendance VALUES(?,?,?,?,?,1) ON CONFLICT(session_id,enrollment_id)
    DO UPDATE SET status=excluded.status,reason=excluded.reason,version=academic_attendance.version+1`, cls, session, enrollment, status, reason);
}
export function saveMark(cls, assessment, enrollment, points) {
  run(`INSERT INTO academic_marks VALUES(?,?,?,?,1) ON CONFLICT(assessment_id,enrollment_id)
    DO UPDATE SET points=excluded.points,version=academic_marks.version+1`, cls, assessment, enrollment, points);
}

export function cellChanges(table, idKey, classId, target, enrollment) {
  return get(`SELECT * FROM ${table} WHERE class_id=? AND ${idKey}=? AND enrollment_id=?`, classId, target, enrollment);
}

export function classRecords(id) {
  return {
    attendance: all('SELECT * FROM academic_attendance WHERE class_id=?', id),
    marks: all('SELECT * FROM academic_marks WHERE class_id=?', id),
  };
}

export function writeAudit(actor, action, target, { year_id = null, classId = null, detail = {} } = {}) {
  run(`INSERT INTO academic_audit(year_id,class_id,actor,action,target,detail) VALUES(?,?,?,?,?,?)`,
    year_id, classId, actor, action, String(target), JSON.stringify(detail));
}

export function listAudit(yearId) {
  return all('SELECT * FROM academic_audit WHERE (? IS NULL OR year_id=?) ORDER BY id DESC LIMIT 150', yearId, yearId)
    .map((entry) => ({ ...entry, detail: JSON.parse(entry.detail) }));
}
