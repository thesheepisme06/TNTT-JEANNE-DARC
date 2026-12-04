import { parseArgs } from 'node:util';
import { leadership, readProgram, readRosters, readTeachingTeams, readWorkbook, isCancelledProgramLesson } from '../parish-workbooks.mjs';

const { values } = parseArgs({ options: { 'parish-review': { type: 'boolean' }, program: { type: 'string' }, roster: { type: 'string' } } });
if (!values['parish-review'] || !values.program || !values.roster) throw new Error('Hãy chạy import:academic-review với --program và --roster.');

const [programBook, rosterBook] = await Promise.all([readWorkbook(values.program), readWorkbook(values.roster)]);
const program = readProgram(programBook);
const rosters = readRosters(rosterBook);
const teams = readTeachingTeams(rosterBook, program.columns);
const leaders = leadership(teams);
if (!program.startYear) throw new Error('Không xác định được năm giáo lý từ tiêu đề chương trình.');
const start = program.startYear, starts = `${start}-08-01`, ends = `${start + 1}-07-31`;
if ([...program.dates].some((day) => day < starts || day > ends)) throw new Error('Chương trình có ngày nằm ngoài năm giáo lý.');
const normalize = (value) => value.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi');
const numbers = { classes: 0, rosters: rosters.size, enrollments: 0, addedEnrollments: 0, sessions: 0 };
const [{ all, get, run, transaction }, { academicAccounts, nameAcademicAccounts }, { writeAudit }] = await Promise.all([
  import('../database.mjs'), import('./fixtures.mjs'), import('./repository.mjs'),
]);

transaction(() => {
  nameAcademicAccounts();
  let year = get('SELECT * FROM academic_years WHERE starts_on=? AND ends_on=?', starts, ends);
  if (!year) {
    if (get('SELECT 1 FROM academic_years WHERE starts_on<=? AND ends_on>=?', ends, starts)) throw new Error('Khoảng năm giáo lý bị trùng.');
    const insert = run('INSERT INTO academic_years(name,starts_on,ends_on) VALUES(?,?,?)', `${start}–${start + 1}`, starts, ends);
    year = { id: Number(insert.lastInsertRowid), closed: 0 };
  }
  if (year.closed) throw new Error('Năm giáo lý đã khóa.');
  const classes = new Map();
  for (const { classId } of program.columns) {
    const catalog = get('SELECT name FROM classes WHERE id=?', classId);
    if (!catalog) throw new Error('Chương trình chứa lớp không có trong danh mục.');
    const name = classId === 'hiep-1' ? 'Hiệp' : catalog.name;
    run(`INSERT INTO academic_classes(year_id,sector_code,name,source_code) VALUES(?,?,?,?)
      ON CONFLICT(year_id,source_code) WHERE source_code IS NOT NULL DO NOTHING`, year.id, classId.split('-')[0], name, classId);
    const cls = get('SELECT id FROM academic_classes WHERE year_id=? AND source_code=?', year.id, classId).id;
    classes.set(classId, cls);
    numbers.classes++;
    run('DELETE FROM academic_class_directory WHERE class_id=?', cls);
    [...new Set(teams.get(classId) || [])].forEach((teacher, position) => run('INSERT INTO academic_class_directory VALUES(?,?,?)', cls, teacher, position));
    const existing = new Map();
    for (const { display_name } of all('SELECT display_name FROM academic_enrollments WHERE class_id=?', cls)) {
      const key = normalize(display_name);
      existing.set(key, (existing.get(key) || 0) + 1);
    }
    for (const student of rosters.get(classId) || []) {
      numbers.enrollments++;
      const key = normalize(student);
      const matches = existing.get(key) || 0;
      if (matches) { existing.set(key, matches - 1); continue; }
      const person = run('INSERT INTO academic_people(name) VALUES(?)', student).lastInsertRowid;
      run('INSERT INTO academic_enrollments(person_id,class_id,year_id,display_name,joined_on) VALUES(?,?,?,?,?)', person, cls, year.id, student, starts);
      numbers.addedEnrollments++;
    }
  }
  const assignmentKey = `parish-review-khoi-${year.id}`;
  if (!get('SELECT 1 FROM settings WHERE key=?', assignmentKey)) {
    const thi3 = classes.get('thieu-3');
    if (!thi3) throw new Error('Chương trình cần có lớp Thiếu 3 để phân công tài khoản thử.');
    run('INSERT OR IGNORE INTO academic_teachers VALUES(?,?)', thi3, academicAccounts[2].email);
    run('INSERT INTO settings VALUES(?)', assignmentKey);
  }
  for (const [index, [position, name]] of leaders.entries()) {
    run(`INSERT INTO parish_leadership(position,name,rank) VALUES(?,?,?)
      ON CONFLICT(position) DO UPDATE SET name=excluded.name,rank=excluded.rank`, position, name, index);
  }
  for (const item of program.lessons) {
    const stopped = isCancelledProgramLesson(item.title);
    run(`INSERT INTO academic_sessions(class_id,held_on,slot,title,state,notes,source_title,source_notes,source_key) VALUES(?,?,1,?,?,?,?,?,?)
      ON CONFLICT(class_id,source_key) WHERE source_key IS NOT NULL DO UPDATE SET
        version=academic_sessions.version + CASE WHEN
          (academic_sessions.title=academic_sessions.source_title AND academic_sessions.title<>excluded.title) OR
          (academic_sessions.notes=academic_sessions.source_notes AND academic_sessions.notes<>excluded.notes) THEN 1 ELSE 0 END,
        title=CASE WHEN academic_sessions.title=academic_sessions.source_title THEN excluded.title ELSE academic_sessions.title END,
        notes=CASE WHEN academic_sessions.notes=academic_sessions.source_notes THEN excluded.notes ELSE academic_sessions.notes END,
        source_title=excluded.source_title,source_notes=excluded.source_notes
      WHERE academic_sessions.source_title IS NOT NULL`, classes.get(item.class_id), item.date, item.title, stopped ? 'cancelled' : 'planned',
    item.description, item.title, item.description, item.date);
    numbers.sessions++;
  }
  writeAudit('local-cli', 'review.workbooks.import', year.id, { year_id: year.id, detail: numbers });
});
console.log(JSON.stringify({ schoolYear: `${start}–${start + 1}`, ...numbers }));
