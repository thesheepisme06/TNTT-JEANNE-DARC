import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { dateKey, sunday } from '../frontend/calendar.mjs';
import { googleEmail } from './members.mjs';
import { migrateAcademic } from './academic/migrations.mjs';

export const parishReview = process.argv.includes('--parish-review');
export const academicDemo = parishReview || process.argv.includes('--academic-demo');
export const demo = academicDemo || process.argv.includes('--demo');
export const classPreview = process.argv.includes('--class-preview');
const path = resolve(parishReview ? './data/parish-review.sqlite' : academicDemo ? './data/academic-demo.sqlite' : classPreview ? './data/class-preview.sqlite' : demo ? './data/demo.sqlite' : process.env.DATABASE_PATH || './data/parish.sqlite');
mkdirSync(dirname(path), { recursive: true });
export const db = new DatabaseSync(path);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
  CREATE TABLE IF NOT EXISTS classes (id TEXT PRIMARY KEY, name TEXT UNIQUE NOT NULL, sector TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS users (email TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL, google_id TEXT UNIQUE,
    admin_access INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS assignments (
    email TEXT REFERENCES users(email) ON DELETE CASCADE, class_id TEXT REFERENCES classes(id), PRIMARY KEY(email,class_id)
  );
  CREATE TABLE IF NOT EXISTS class_staff (
    class_id TEXT REFERENCES classes(id), name TEXT NOT NULL, position INTEGER NOT NULL,
    PRIMARY KEY(class_id,name)
  );
  CREATE TABLE IF NOT EXISTS parish_leadership (
    position TEXT PRIMARY KEY, name TEXT NOT NULL, rank INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS program_imports (class_id TEXT REFERENCES classes(id), date TEXT NOT NULL, number INTEGER NOT NULL, label TEXT NOT NULL,
    default_teacher TEXT NOT NULL DEFAULT '',
    PRIMARY KEY(class_id,date,number));
  CREATE TABLE IF NOT EXISTS students (id INTEGER PRIMARY KEY, name TEXT NOT NULL, class_id TEXT NOT NULL REFERENCES classes(id));
  CREATE TABLE IF NOT EXISTS attendance (
    student_id INTEGER REFERENCES students(id) ON DELETE CASCADE, date TEXT NOT NULL, status TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT '', PRIMARY KEY(student_id,date)
  );
  CREATE TABLE IF NOT EXISTS scores (
    student_id INTEGER PRIMARY KEY REFERENCES students(id) ON DELETE CASCADE, scores TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS lessons (
    class_id TEXT REFERENCES classes(id), date TEXT NOT NULL, number INTEGER NOT NULL, time TEXT NOT NULL,
    title TEXT NOT NULL, description TEXT NOT NULL, tasks TEXT NOT NULL, teacher TEXT NOT NULL, assistant TEXT NOT NULL,
    PRIMARY KEY(class_id,date,number)
  );
  CREATE TABLE IF NOT EXISTS feasts (date TEXT PRIMARY KEY, title TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS notices (
    id INTEGER PRIMARY KEY, email TEXT REFERENCES users(email) ON DELETE CASCADE, message TEXT NOT NULL,
    created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, seen INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, email TEXT REFERENCES users(email) ON DELETE CASCADE, expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS pending_login (token TEXT PRIMARY KEY, verifier TEXT NOT NULL, expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY);
  CREATE INDEX IF NOT EXISTS students_by_class ON students(class_id);
  CREATE INDEX IF NOT EXISTS attendance_by_date ON attendance(date);
  CREATE INDEX IF NOT EXISTS assignments_by_class ON assignments(class_id);
  CREATE INDEX IF NOT EXISTS notices_by_member ON notices(email,id);
`);

export function all(sql, ...params) { return db.prepare(sql).all(...params); }
export function get(sql, ...params) { return db.prepare(sql).get(...params); }
export function run(sql, ...params) { return db.prepare(sql).run(...params); }
export function transaction(work, { readOnly = false } = {}) {
  db.exec(readOnly ? 'BEGIN' : 'BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

migrateAcademic(db, transaction);

export const lessonColumns = ['class_id', 'date', 'number', 'time', 'title', 'description', 'tasks', 'teacher', 'assistant'];
export function saveLesson(lesson) {
  run(`INSERT INTO lessons VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(class_id,date,number) DO UPDATE SET
    time=excluded.time,title=excluded.title,description=excluded.description,tasks=excluded.tasks,
    teacher=excluded.teacher,assistant=excluded.assistant`, ...lessonColumns.map((key) => lesson[key]));
}

const sectors = [['chi', 'Chiên Con', 1], ['au', 'Ấu', 3], ['thieu', 'Thiếu', 3], ['nghia', 'Nghĩa', 3], ['hiep', 'Hiệp', 2], ['du', 'Dự Trưởng', 1]];
export const demoUsers = {
  admin: 'minh.anh@example.test', staff: 'hanh.chinh@example.test', teacher: 'gia.han@example.test',
};

transaction(() => {
  if (!all('PRAGMA table_info(users)').some(({ name }) => name === 'admin_access')) {
    db.exec('ALTER TABLE users ADD COLUMN admin_access INTEGER NOT NULL DEFAULT 0');
  }
  if (!all('PRAGMA table_info(users)').some(({ name }) => name === 'enabled')) {
    db.exec('ALTER TABLE users ADD COLUMN enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1))');
  }
  run("UPDATE users SET role='staff',admin_access=1 WHERE role='board'");
  if (!all('PRAGMA table_info(program_imports)').some(({ name }) => name === 'default_teacher')) {
    db.exec("ALTER TABLE program_imports ADD COLUMN default_teacher TEXT NOT NULL DEFAULT ''");
  }
  for (const [prefix, sector, count] of sectors) {
    for (let level = 1; level <= count; level++) {
      run('INSERT OR IGNORE INTO classes VALUES (?,?,?)', `${prefix}-${level}`, count === 1 ? sector : `${sector} ${level}`, sector);
    }
  }
  if (classPreview || parishReview) return;
  if (!demo) {
    for (const email of (process.env.ADMIN_EMAILS || '').split(',').map((value) => value.trim().toLowerCase()).filter(Boolean)) {
      if (!googleEmail(email)) throw new Error('ADMIN_EMAILS phải chứa các địa chỉ tài khoản Google hợp lệ.');
      run(`INSERT OR IGNORE INTO users(email,name,role) VALUES (?,?,'admin')`, email, email.split('@')[0]);
    }
    return;
  }
  if (get("SELECT key FROM settings WHERE key='demo-seeded'")) return;
  run('INSERT INTO settings VALUES (?)', 'demo-seeded');
  for (const [email, name, role] of [[demoUsers.admin, 'Minh Anh', 'admin'], [demoUsers.staff, 'Bảo Ngọc', 'staff'], [demoUsers.teacher, 'Gia Hân', 'teacher'], ['hoang.nam@example.test', 'Hoàng Nam', 'teacher'], ['thao.vy@example.test', 'Thảo Vy', 'teacher']]) {
    run('INSERT INTO users(email,name,role) VALUES (?,?,?)', email, name, role);
  }
  const classes = all('SELECT * FROM classes ORDER BY rowid');
  const sampleNames = ['Nguyễn Minh An', 'Trần Gia Bảo', 'Lê Ngọc Bích', 'Phạm Anh Duy', 'Võ Hà Giang', 'Đặng Đức Huy', 'Ngô Thanh Lam', 'Bùi Khánh Linh', 'Đỗ Thiên Minh', 'Huỳnh Nhật Nam', 'Vũ Bảo Ngân', 'Phan Tường Vy', 'Lâm Minh Quân', 'Trịnh Thiên Ân', 'Cao Phương Nhi', 'Đinh Minh Khang', 'Lý Ngọc Hân', 'Mai Gia Phúc', 'Lưu Anh Thư', 'Hồ Hoàng Long', 'Tô Thảo My', 'Nghiêm Hải Đăng', 'Châu Thiên Phúc', 'Tạ An Nhiên'];
  const highlights = {
    'au-1': ['Chúa Giêsu đến với chúng ta', 'Gia Hân', '08:00–09:00', 'Tìm hiểu ý nghĩa của việc chuẩn bị tâm hồn đón Chúa.', 'Chuẩn bị tranh minh họa và bút màu.'],
    'thieu-1': ['Dọn đường cho Chúa', 'Hoàng Nam', '08:00–09:00', 'Tìm hiểu sứ mạng của Thánh Gioan Tẩy Giả.', 'Chuẩn bị đoạn Tin Mừng và câu hỏi thảo luận.'],
    'nghia-1': ['Sống niềm hy vọng', 'Thảo Vy', '09:00–10:00', 'Chia sẻ những việc các em có thể làm để nâng đỡ bạn bè.', 'Chuẩn bị phiếu sinh hoạt nhóm.'],
  };
  const date = sunday();
  classes.forEach(({ id }, classIndex) => {
    const sample = highlights[id];
    if (sample) {
      const email = [demoUsers.teacher, 'hoang.nam@example.test', 'thao.vy@example.test'][Object.keys(highlights).indexOf(id)];
      run('INSERT INTO assignments VALUES (?,?)', email, id);
      if (email !== demoUsers.teacher) run('INSERT INTO assignments VALUES (?,?)', demoUsers.teacher, id);
      for (let week = 0; week < 3; week++) {
        const [title, teacher, time, description, tasks] = sample;
        saveLesson({ class_id: id, date: dateKey(date, week * 7), number: 12 + week, time,
          title: week === 0 ? title : ['Lời Chúa trong đời sống', 'Ôn tập và sinh hoạt'][week - 1], description, tasks, teacher, assistant: '' });
      }
    }
    const size = sample ? 18 + classIndex % 5 : 7 + classIndex % 6;
    for (let index = 0; index < size; index++) {
      const student = run('INSERT INTO students(name,class_id) VALUES (?,?)', sampleNames[(index + classIndex * 3) % sampleNames.length], id).lastInsertRowid;
      if (sample && index < size - 2) {
        const status = index === 4 ? 'absent' : index === 2 ? 'late' : 'present';
        run('INSERT INTO attendance VALUES (?,?,?,?)', student, dateKey(date, -7), status, status === 'absent' ? 'Gia đình xin phép.' : '');
      }
    }
  });
  for (const email of Object.values(demoUsers)) {
    run('INSERT INTO notices(email,message) VALUES (?,?)', email, 'Lịch giáo lý Chúa nhật đã được cập nhật.');
  }
});
