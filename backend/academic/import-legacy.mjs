import { parseArgs } from 'node:util';
import { all, demo, classPreview, get, run, transaction } from '../database.mjs';

const { values } = parseArgs({ options: { year: { type: 'string' }, 'include-scores': { type: 'boolean' } } });
if (demo || classPreview || !/^20\d\d$/.test(values.year || '') || Number(values.year) >= 2099) {
  throw new Error('Dùng cơ sở dữ liệu đã sao lưu và chỉ định --year 2026.');
}
const start = Number(values.year), starts = `${start}-08-01`, ends = `${start + 1}-07-31`;
const result = transaction(() => {
  if (get("SELECT 1 FROM academic_legacy_imports WHERE source='legacy-v1'")) throw new Error('Nguồn cũ đã được nhập.');
  if (get('SELECT 1 FROM academic_years WHERE starts_on<=? AND ends_on>=?', ends, starts)) throw new Error('Khoảng năm giáo lý đã tồn tại.');
  const year = Number(run('INSERT INTO academic_years(name,starts_on,ends_on) VALUES(?,?,?)', `${start}–${start + 1}`, starts, ends).lastInsertRowid);
  let imported = 0, ambiguous = 0, marks = 0;
  const outsideYear = get('SELECT count(*) AS count FROM attendance WHERE date<? OR date>?', starts, ends).count;
  for (const old of all('SELECT * FROM classes ORDER BY id')) {
    const sector = old.id.split('-')[0];
    if (!get('SELECT 1 FROM academic_sectors WHERE code=?', sector)) run('INSERT INTO academic_sectors VALUES(?,?)', sector, old.sector);
    const cls = Number(run('INSERT INTO academic_classes(year_id,sector_code,name) VALUES(?,?,?)', year, sector, old.name).lastInsertRowid);
    run('INSERT INTO academic_teachers SELECT ?,email FROM assignments WHERE class_id=?', cls, old.id);
    const columns = values['include-scores'] ? Array.from({ length: 5 }, (_, i) => Number(run(
      'INSERT INTO academic_assessments(class_id,title,position,max_points) VALUES(?,?,?,1000)', cls, `Kiểm tra cũ ${i + 1}`, i + 1).lastInsertRowid)) : [];
    const sessions = new Map();
    const lessons = all('SELECT date,title FROM lessons WHERE class_id=? AND date BETWEEN ? AND ? ORDER BY date,number', old.id, starts, ends);
    for (const lesson of lessons) {
      const day = sessions.get(lesson.date) || [];
      const title = lesson.title.trim() || 'Buổi học đã nhập';
      if (day.length >= 20) throw new Error(`Có quá 20 buổi trong ngày ${lesson.date}.`);
      day.push(Number(run(`INSERT INTO academic_sessions(class_id,held_on,slot,title,state) VALUES(?,?,?,?,'planned')`, cls, lesson.date, day.length + 1, title).lastInsertRowid));
      sessions.set(lesson.date, day);
    }
    for (const student of all('SELECT * FROM students WHERE class_id=? ORDER BY id', old.id)) {
      const person = Number(run('INSERT INTO academic_people(name,legacy_student_id) VALUES(?,?)', student.name, student.id).lastInsertRowid);
      const enrollment = Number(run(`INSERT INTO academic_enrollments(person_id,class_id,year_id,display_name,joined_on) VALUES(?,?,?,?,?)`, person, cls, year, student.name, starts).lastInsertRowid);
      for (const mark of all('SELECT * FROM attendance WHERE student_id=? AND date BETWEEN ? AND ?', student.id, starts, ends)) {
        let days = sessions.get(mark.date);
        if (days?.length > 1 || !['present', 'late', 'absent'].includes(mark.status) || (mark.status === 'absent' && !mark.reason?.trim())) {
          ambiguous++;
          continue;
        }
        if (!days) {
          days = [Number(run(`INSERT INTO academic_sessions(class_id,held_on,slot,title,state) VALUES(?,?,1,'Buổi từ sổ điểm danh','held')`, cls, mark.date).lastInsertRowid)];
          sessions.set(mark.date, days);
        }
        run("UPDATE academic_sessions SET state='held' WHERE id=?", days[0]);
        run('INSERT INTO academic_attendance VALUES(?,?,?,?,?,1)', cls, days[0], enrollment, mark.status, mark.status === 'absent' ? mark.reason.trim() : '');
        imported++;
      }
      if (columns.length) {
        const raw = get('SELECT scores FROM scores WHERE student_id=?', student.id);
        if (!raw) continue;
        const values = JSON.parse(raw.scores);
        if (!Array.isArray(values) || values.length !== 5 || values.some((score) => score !== null && (!Number.isFinite(score) || score < 0 || score > 10))) {
          throw new Error('Có điểm cũ không hợp lệ. Đợt nhập được hoàn tác.');
        }
        values.forEach((score, i) => {
          if (score === null) return;
          run('INSERT INTO academic_marks VALUES(?,?,?,?,1)', cls, columns[i], enrollment, Math.round(score * 100));
          marks++;
        });
      }
    }
  }
  run("INSERT INTO academic_legacy_imports(source,year_id) VALUES('legacy-v1',?)", year);
  run(`INSERT INTO academic_audit(year_id,actor,action,target,detail) VALUES(?,'local-cli','legacy.import','legacy-v1',?)`, year, JSON.stringify({ imported, ambiguous, outsideYear, marks }));
  return { year, imported, ambiguous, outsideYear, marks };
});
console.log(JSON.stringify(result));
