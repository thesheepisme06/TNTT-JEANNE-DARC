import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import ExcelJS from 'exceljs';
import { all, classPreview, demo, demoUsers, get, run, saveLesson, transaction } from './database.mjs';
import { googleEmail, memberRoles } from './members.mjs';

const { values: options } = parseArgs({ options: {
  program: { type: 'string' }, roster: { type: 'string' }, accounts: { type: 'string' }, demo: { type: 'boolean' },
  students: { type: 'string' }, 'class-preview': { type: 'boolean' },
} });
if (!options.program || !options.roster) throw new Error('Hãy truyền đường dẫn tệp --program và --roster.');
if (demo && (options.accounts || options.students || classPreview)) throw new Error('Bản demo mẫu dùng dữ liệu giả lập.');
if (classPreview && (options.students !== 'thieu-3' || !options.accounts)) throw new Error('Bản xem thử cục bộ cần --students thieu-3 và tệp --accounts.');

const classes = new Map([
  ['chien con', 'chi-1'], ['au 1', 'au-1'], ['au 2', 'au-2'], ['au 3', 'au-3'],
  ['thieu 1', 'thieu-1'], ['thieu 2', 'thieu-2'], ['thieu 3', 'thieu-3'],
  ['nghia 1', 'nghia-1'], ['nghia 2', 'nghia-2'], ['hiep', 'hiep-1'], ['du truong', 'du-1'],
]);
const text = (cell) => cell.text.trim().replace(/\r\n/g, '\n');
const key = (value) => value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd').replace(/\s+/g, ' ').trim();

async function readWorkbook(path) {
  const book = new ExcelJS.Workbook();
  await book.xlsx.readFile(path, { ignoreNodes: ['drawing', 'legacyDrawing', 'conditionalFormatting'] });
  return book;
}

function readProgram(book) {
  const sheet = book.worksheets.find((item) => key(text(item.getCell('A1'))).startsWith('chuong trinh nam hoc'));
  if (!sheet) throw new Error('Không tìm thấy trang chương trình năm học.');
  const columns = Array.from({ length: 11 }, (_, index) => {
    const column = index + 4;
    const header = text(sheet.getRow(2).getCell(column));
    const [label, staff = ''] = header.split(/\s*-\s*/, 2);
    const classId = classes.get(key(label.split(/\n|\(/)[0]));
    if (!classId) throw new Error(`Không nhận ra lớp ở cột ${column} của chương trình.`);
    return { column, classId, staff: staff.split(/[,\n]/).map((name) => name.trim()).filter(Boolean) };
  });
  if (new Set(columns.map(({ classId }) => classId)).size !== columns.length) throw new Error('Chương trình có cột lớp bị trùng.');
  const lessons = [];
  const dates = new Set();
  sheet.eachRow((row, index) => {
    if (index < 3) return;
    const dateCell = row.getCell(2);
    const value = dateCell.value instanceof Date ? dateCell.value : dateCell.result;
    if (!(value instanceof Date)) {
      if (key(text(row.getCell(1))) === 'cn') throw new Error(`Ngày học không hợp lệ ở dòng ${index}.`);
      return;
    }
    const date = value.toISOString().slice(0, 10);
    if (dates.has(date)) throw new Error(`Ngày học bị trùng ở dòng ${index}.`);
    dates.add(date);
    const week = /^tuần\s+(\d+)$/i.exec(text(row.getCell(3)));
    const label = week ? `Tuần ${week[1]}` : 'Sinh hoạt chung';
    const note = text(row.getCell(15));
    for (const { column, classId } of columns) {
      // ExcelJS exposes the master value for both horizontal and vertical merged cells.
      const title = text(row.getCell(column));
      if (title) lessons.push({ class_id: classId, date, number: week ? Number(week[1]) : 1, label, title,
        description: note ? `Ghi chú chương trình: ${note}` : '', time: '', tasks: '', teacher: '', assistant: '' });
    }
  });
  if (!lessons.length) throw new Error('Chương trình không có buổi học để nhập.');
  return { columns, lessons, dates };
}

function readTeachingTeams(book, columns) {
  const teams = new Map();
  for (const sheet of book.worksheets) {
    const label = key(sheet.name);
    const classId = classes.get(label === 'chien' ? 'chien con' : label);
    if (!classId) continue;
    if (key(text(sheet.getCell('A2'))) !== 'truong:') throw new Error(`Không tìm thấy nhóm huynh trưởng ở trang ${sheet.name}.`);
    const names = [];
    for (let row = 3; row <= 10; row++) {
      const name = text(sheet.getCell(`A${row}`));
      if (key(name).startsWith('ky hieu')) break;
      if (name) names.push(name);
    }
    if (!names.length) throw new Error(`Trang ${sheet.name} chưa ghi tên huynh trưởng.`);
    teams.set(classId, names);
  }
  for (const { classId, staff } of columns) {
    const names = teams.get(classId) || [];
    const supplemental = staff.filter((alias) => !names.some((name) => key(name).endsWith(` ${key(alias)}`)));
    if (names.length || supplemental.length) teams.set(classId, [...names, ...supplemental]);
  }
  return teams;
}

function leadership(teams) {
  const find = (classId, suffix) => {
    const name = teams.get(classId)?.find((person) => key(person).endsWith(suffix));
    if (!name) throw new Error(`Không tìm thấy chức vụ xứ đoàn trong danh sách lớp ${classId}.`);
    return name;
  };
  return [
    ['Xứ đoàn trưởng', find('au-3', 'pham nguyen minh nhan')],
    ['Xứ đoàn phó nội', find('nghia-1', 'phan thi tu khuyen')],
    ['Xứ đoàn phó ngoại', find('hiep-1', 'nguyen thai tuan')],
    ['Thư ký', find('au-1', 'pham kim xuan')],
    ['Thủ quỹ', find('au-2', 'le dang tuan kiet')],
  ];
}

function readStudentNames(book, classId) {
  const sheet = book.worksheets.find((item) => {
    const label = key(item.name);
    return classes.get(label === 'chien' ? 'chien con' : label) === classId;
  });
  if (!sheet) throw new Error(`Không tìm thấy trang danh sách lớp ${classId}.`);
  const header = Array.from({ length: 15 }, (_, index) => sheet.getRow(index + 1))
    .find((row) => key(text(row.getCell(1))) === 'stt' && key(text(row.getCell(3))).startsWith('ho va ten'));
  if (!header) throw new Error('Không tìm thấy cột họ và tên trong danh sách lớp.');
  const names = [];
  sheet.eachRow((row, index) => {
    if (index <= header.number || !/^\d+$/.test(text(row.getCell(1)))) return;
    const lastAndMiddle = row.getCell(3);
    const first = row.getCell(4);
    const name = [text(lastAndMiddle), first.isMerged && first.master.address === lastAndMiddle.address ? '' : text(first)]
      .filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
    if (name) names.push(name);
  });
  if (!names.length) throw new Error(`Danh sách lớp ${classId} chưa có học sinh.`);
  return names;
}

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
    const team = /^(nghi|khong hoc|khong sinh hoat)\b/.test(key(lesson.title)) ? '' : (teams.get(lesson.class_id) || []).join(', ');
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
