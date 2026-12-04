import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { readWorkbook, readProgram, readTeachingTeams, leadership, readStudentNames, isCancelledProgramLesson } from './parish-workbooks.mjs';
import { all, classPreview, demo, demoUsers, get, run, saveLesson, transaction } from './database.mjs';
import { googleEmail, memberRoles } from './members.mjs';

const { values: options } = parseArgs({ options: {
  program: { type: 'string' }, roster: { type: 'string' }, accounts: { type: 'string' }, demo: { type: 'boolean' },
  students: { type: 'string' }, 'class-preview': { type: 'boolean' },
} });
if (!options.program || !options.roster) throw new Error('Hãy truyền đường dẫn tệp --program và --roster.');
if (demo && (options.accounts || options.students || classPreview)) throw new Error('Bản demo mẫu dùng dữ liệu giả lập.');
if (classPreview && (options.students !== 'thieu-3' || !options.accounts)) throw new Error('Bản xem thử cục bộ cần --students thieu-3 và tệp --accounts.');

function loadAccounts(path) {
  if (!path) return [];
  const accounts = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
  const allowedClasses = new Set(all('SELECT id FROM classes').map(({ id }) => id));
  if (!Array.isArray(accounts) || accounts.some((item) => !item || typeof item.email !== 'string' ||
    item.email !== item.email.toLowerCase() || !googleEmail(item.email) || typeof item.name !== 'string' ||
    !item.name.trim() || !memberRoles.includes(item.role) || !Array.isArray(item.classes) ||
    (item.admin_access !== undefined && typeof item.admin_access !== 'boolean') ||
    item.classes.some((id) => !allowedClasses.has(id)))) throw new Error('Tệp tài khoản có email, vai trò hoặc lớp không hợp lệ.');
  if (new Set(accounts.map(({ email }) => email)).size !== accounts.length) throw new Error('Tệp tài khoản có email bị trùng.');
  return accounts;
}

const [programBook, rosterBook] = await Promise.all([readWorkbook(options.program), readWorkbook(options.roster)]);
const program = readProgram(programBook);
const teams = readTeachingTeams(rosterBook, program.columns);
const leaders = leadership(teams);
const configuredAccounts = loadAccounts(options.accounts);
const accounts = classPreview ? configuredAccounts.filter(({ role, classes }) => role === 'teacher' && classes.length === 1 && classes[0] === 'thieu-3') : configuredAccounts;
if (classPreview && accounts.length !== 1) throw new Error('Tệp tài khoản xem thử cần đúng một huynh trưởng chỉ phụ trách Thiếu 3.');
const students = options.students ? readStudentNames(rosterBook, options.students) : [];

let added = 0;

transaction(() => {
  run("UPDATE classes SET name='Hiệp' WHERE id='hiep-1'");
  if (demo && !get("SELECT key FROM settings WHERE key='demo-parish-imported'")) {
    run(`DELETE FROM lessons WHERE (class_id, teacher) IN (('au-1','Gia Hân'),('thieu-1','Hoàng Nam'),('nghia-1','Thảo Vy'))
      AND title IN ('Chúa Giêsu đến với chúng ta','Dọn đường cho Chúa','Sống niềm hy vọng','Lời Chúa trong đời sống','Ôn tập và sinh hoạt')`);
    run('DELETE FROM assignments WHERE email=?', demoUsers.teacher);
    run('INSERT INTO assignments VALUES (?,?)', demoUsers.teacher, 'thieu-3');
    run('INSERT INTO settings VALUES (?)', 'demo-parish-imported');
  }
  for (const [classId, names] of teams) {
    run('DELETE FROM class_staff WHERE class_id=?', classId);
    names.forEach((name, index) => run('INSERT INTO class_staff VALUES (?,?,?)', classId, name, index));
  }
  leaders.forEach(([position, name], rank) => run(`INSERT INTO parish_leadership VALUES (?,?,?)
    ON CONFLICT(position) DO UPDATE SET name=excluded.name,rank=excluded.rank`, position, name, rank));
  for (const lesson of program.lessons) {
    const fields = [lesson.class_id, lesson.date, lesson.number];
    const existing = get('SELECT time,tasks,teacher,assistant FROM lessons WHERE class_id=? AND date=? AND number=?', ...fields);
    const previous = get('SELECT default_teacher FROM program_imports WHERE class_id=? AND date=? AND number=?', ...fields);
    const team = isCancelledProgramLesson(lesson.title) ? '' : (teams.get(lesson.class_id) || []).join(', ');
    const hasOverride = existing && (previous ? existing.teacher !== previous.default_teacher : Boolean(existing.teacher));
    saveLesson({ ...lesson, ...existing, teacher: hasOverride ? existing.teacher : team });
    run(`INSERT INTO program_imports(class_id,date,number,label,default_teacher) VALUES (?,?,?,?,?)
      ON CONFLICT(class_id,date,number) DO UPDATE SET label=excluded.label,default_teacher=excluded.default_teacher`,
      ...fields, lesson.label, team);
  }
  for (const { email, name, role, admin_access, classes: classIds } of accounts) {
    run(`INSERT INTO users(email,name,role,admin_access) VALUES (?,?,?,?) ON CONFLICT(email) DO UPDATE SET
      name=excluded.name,role=excluded.role,admin_access=excluded.admin_access`, email, name, role, role === 'staff' && admin_access ? 1 : 0);
    run('DELETE FROM assignments WHERE email=?', email);
    for (const id of new Set(classIds)) run('INSERT INTO assignments VALUES (?,?)', email, id);
  }
  if (options.students) {
    const present = new Map();
    const nameKey = (name) => name.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
    for (const { name } of all('SELECT name FROM students WHERE class_id=?', options.students)) {
      const key = nameKey(name);
      present.set(key, (present.get(key) || 0) + 1);
    }
    for (const name of students) {
      const key = nameKey(name);
      const matches = present.get(key) || 0;
      if (matches) present.set(key, matches - 1);
      else added += run('INSERT INTO students(name,class_id) VALUES (?,?)', name, options.students).changes;
    }
  }
});

console.log(`Đã cập nhật ${program.lessons.length} mục lịch trên ${program.dates.size} ngày, ${teams.size} nhóm phụ trách, ${leaders.length} chức vụ và ${accounts.length} tài khoản (${classPreview ? 'xem thử Thiếu 3' : demo ? 'dùng thử' : 'cơ sở dữ liệu chính'}).`);
if (options.students) console.log(`Đã đọc ${students.length} học sinh lớp ${options.students}, thêm ${added} hồ sơ mới.`);
