import { all, get, run, transaction } from '../database.mjs';
import { dateKey, sunday, today } from '../../frontend/calendar.mjs';
import { validatePolicy } from './grading.mjs';
import { academicAccounts, nameAcademicAccounts } from './fixtures.mjs';

function updateSampleAssignments() {
  if (get("SELECT 1 FROM settings WHERE key='academic-fixtures-roles-v2'")) return;
  const khoi = academicAccounts[2].email;
  const years = all("SELECT id FROM academic_years WHERE closed=0");
  for (const { id } of years) {
    const target = get("SELECT id FROM academic_classes WHERE year_id=? AND sector_code='thieu' AND name='Thiếu 3'", id);
    const current = get(`SELECT a.class_id FROM academic_teachers a JOIN academic_classes c ON c.id=a.class_id
      WHERE c.year_id=? AND a.email=?`, id, khoi);
    if (!target || !current || target.id === current.class_id) continue;
    const exchange = get("SELECT email FROM academic_teachers WHERE class_id=? AND email='glv07@example.test'", target.id);
    run('DELETE FROM academic_teachers WHERE class_id=? AND email=?', current.class_id, khoi);
    run('INSERT OR IGNORE INTO academic_teachers VALUES (?,?)', target.id, khoi);
    if (exchange) {
      run('DELETE FROM academic_teachers WHERE class_id=? AND email=?', target.id, exchange.email);
      run('INSERT OR IGNORE INTO academic_teachers VALUES (?,?)', current.class_id, exchange.email);
    }
  }
  run("INSERT INTO settings VALUES ('academic-fixtures-roles-v2')");
}

export function seedAcademic() {
  transaction(() => {
    nameAcademicAccounts();
    if (get("SELECT 1 FROM settings WHERE key='academic-fixtures-v1'")) { updateSampleAssignments(); return; }
    const now = today();
    const current = Number(now.slice(0, 4)) - (now.slice(5, 7) < '08' ? 1 : 0);
    const codes = all('SELECT id,name FROM classes ORDER BY rowid LIMIT 10');
    const teachers = Array.from({ length: 50 }, (_, i) => {
      const number = String(i + 1).padStart(2, '0');
      const email = `glv${number}@example.test`;
      run("INSERT OR IGNORE INTO users(email,name,role) VALUES (?,?,'teacher')", email, `Giáo lý viên mẫu ${number}`);
      return email;
    });
    const khoiClass = codes.findIndex(({ id }) => id === 'thieu-3');
    if (khoiClass > 0) [teachers[0], teachers[khoiClass]] = [teachers[khoiClass], teachers[0]];
    const names = Array.from({ length: 150 }, (_, i) => `Thiếu nhi mẫu ${String(i + 1).padStart(3, '0')}`);
    const people = names.map((name) => Number(run('INSERT INTO academic_people(name) VALUES(?)', name).lastInsertRowid));
    for (const start of [current - 1, current]) {
      const starts = `${start}-08-01`, ends = `${start + 1}-07-31`;
      const closed = start < current;
      const year = Number(run('INSERT INTO academic_years(name,starts_on,ends_on,closed) VALUES(?,?,?,?)', `${start}–${start + 1}`, starts, ends, Number(closed)).lastInsertRowid);
      for (const [classIndex, item] of codes.entries()) {
        const cls = Number(run('INSERT INTO academic_classes(year_id,sector_code,name) VALUES(?,?,?)', year, item.id.split('-')[0], item.name).lastInsertRowid);
        teachers.filter((_, index) => index % codes.length === classIndex)
          .forEach((email) => run('INSERT INTO academic_teachers VALUES(?,?)', cls, email));
        if (classIndex === 0) run('INSERT INTO academic_teachers VALUES(?,?)', cls, 'hanh.chinh@example.test');
        const roster = Array.from({ length: 15 }, (_, index) => {
          const person = (classIndex * 15 + index + (closed ? 0 : 15)) % names.length;
          return Number(run(`INSERT INTO academic_enrollments(person_id,class_id,year_id,display_name,joined_on) VALUES(?,?,?,?,?)`,
            people[person], cls, year, names[person], starts).lastInsertRowid);
        });
        const columns = Array.from({ length: 6 }, (_, i) => Number(run(`INSERT INTO academic_assessments(class_id,title,position,max_points) VALUES(?,?,?,?)`,
          cls, `Kiểm tra ${i + 1}`, i + 1, 1000).lastInsertRowid));
        const rule = validatePolicy({ method: 'weighted', missing: 'ignore', attendanceBase: 'held', decimals: 2,
          components: columns.map((id, i) => ({ assessment: id, weight: i === 5 ? 2 : 1 })),
          promotion: { logic: 'all', rules: [{ metric: 'grade', op: 'gte', value: 5 }, { metric: 'attendance', op: 'gte', value: 75 }] } }, new Set(columns));
        run('INSERT INTO academic_policies(class_id,revision,definition,actor) VALUES(?,1,?,?)', cls, JSON.stringify(rule), 'seed');
        for (let index = 0; index < 40; index++) {
          const day = dateKey(sunday(starts), index * 7);
          const held = closed || day < now;
          const session = Number(run('INSERT INTO academic_sessions(class_id,held_on,slot,title,state) VALUES(?,?,1,?,?)',
            cls, day, `Buổi ${index + 1}`, held ? 'held' : 'planned').lastInsertRowid);
          if (held) roster.forEach((enrollment, i) => {
            const absence = (i + index) % 11 === 0;
            run('INSERT INTO academic_attendance VALUES(?,?,?,?,?,1)', cls, session, enrollment, absence ? 'absent' : i % 7 ? 'present' : 'late', absence ? 'Lý do minh họa' : '');
          });
        }
        for (const [columnIndex, column] of columns.entries()) if (closed || columnIndex < 2) {
          roster.forEach((enrollment, index) => run('INSERT INTO academic_marks VALUES(?,?,?,?,1)', cls, column, enrollment, 550 + (index * 37 + columnIndex * 13) % 450));
        }
      }
    }
    run("INSERT INTO settings(key) VALUES('academic-fixtures-v1')");
    run("INSERT INTO settings(key) VALUES('academic-fixtures-roles-v2')");
  });
}
