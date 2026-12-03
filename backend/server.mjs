import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { all, get, run, demo, demoUsers, saveLesson, transaction } from './database.mjs';
import { currentUser, google, googleEnabled, logout, origin, port, setDemoRole } from './auth.mjs';
import { excelType, parseWorkbook, template } from './workbook.mjs';
import { dateKey, sunday } from '../frontend/calendar.mjs';

const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/app.mjs', ['app.mjs', 'text/javascript; charset=utf-8']],
  ['/icons.mjs', ['icons.mjs', 'text/javascript; charset=utf-8']],
  ['/calendar.mjs', ['calendar.mjs', 'text/javascript; charset=utf-8']],
  ['/advent.jpg', ['advent.jpg', 'image/jpeg']],
]);

class RequestError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}
function fail(message, status = 400) { throw new RequestError(message, status); }
function json(response, body, status = 200) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(body));
}
async function rawBody(request, limit) {
  const parts = [];
  let size = 0;
  for await (const part of request.iterator({ destroyOnReturn: false })) {
    size += part.length;
    if (size > limit) {
      request.resume();
      fail('Dữ liệu gửi lên vượt quá giới hạn.', 413);
    }
    parts.push(part);
  }
  return Buffer.concat(parts);
}
async function body(request) {
  const data = await rawBody(request, 256 * 1024);
  try {
    const value = JSON.parse(data);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value;
  } catch { fail('Dữ liệu gửi lên không hợp lệ.'); }
}
function clean(value, limit, required = false) {
  if (value === undefined && !required) return '';
  if (typeof value !== 'string' || value.trim().length > limit || (required && !value.trim())) {
    fail(`Vui lòng kiểm tra các ô bắt buộc và độ dài tối đa ${limit} ký tự.`);
  }
  return value.trim();
}
function validDate(value, weekly = false) {
  if (typeof value !== 'string' || !/^20\d\d-\d\d-\d\d$/.test(value) || !Number.isFinite(Date.parse(value)) || dateKey(value) !== value || (weekly && sunday(value) !== value)) {
    fail(weekly ? 'Hãy chọn ngày Chúa nhật để điểm danh.' : 'Ngày học không hợp lệ.');
  }
  return value;
}
function folded(value) {
  return value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd');
}
function classIds(user) {
  return user.role === 'teacher' ? all('SELECT class_id AS id FROM assignments WHERE email=?', user.email).map(({ id }) => id)
    : all('SELECT id FROM classes ORDER BY rowid').map(({ id }) => id);
}
function canManage(user) {
  if (user.role === 'teacher') fail('Bạn cần quyền ban hành chính hoặc quản trị.', 403);
}
function lessonInput(value) {
  if (!get('SELECT 1 FROM classes WHERE id=?', String(value.class_id))) fail('Lớp không tồn tại.');
  if (!Number.isInteger(value.number) || value.number < 1 || value.number > 999) fail('Buổi số phải từ 1 đến 999.');
  return {
    class_id: value.class_id, date: validDate(value.date), number: value.number, time: clean(value.time, 40),
    title: clean(value.title, 200, true), description: clean(value.description, 4000), tasks: clean(value.tasks, 4000),
    teacher: clean(value.teacher, 150), assistant: clean(value.assistant, 150),
  };
}
function studentIds(id) {
  return new Set(all('SELECT id FROM students WHERE class_id=?', id).map((student) => student.id));
}

async function api(request, response, url) {
  const path = url.pathname;
  const method = request.method;
  const user = currentUser(request);
  if (path === '/api/session' && method === 'GET') return json(response, { user, demo, googleEnabled });
  if (path === '/api/demo-role' && method === 'POST' && demo) {
    const { role } = await body(request);
    if (!Object.hasOwn(demoUsers, role)) fail('Vai trò không hợp lệ.');
    setDemoRole(response, role);
    return json(response, { ok: true });
  }
  if (!user) fail('Vui lòng đăng nhập.', 401);
  if (path === '/api/logout' && method === 'POST') {
    logout(request, response);
    return json(response, { ok: true });
  }
  const ids = classIds(user);
  const allowed = (item) => ids.includes(item.class_id ?? item.id);
  if (path === '/api/overview' && method === 'GET') {
    const classes = all(`SELECT c.*, (SELECT count(*) FROM students s WHERE s.class_id=c.id) AS count,
      (SELECT group_concat(u.name, ', ') FROM assignments a JOIN users u USING(email) WHERE a.class_id=c.id) AS teachers
      FROM classes c ORDER BY c.rowid`).filter(allowed);
    const students = all('SELECT * FROM students ORDER BY name COLLATE NOCASE').filter(allowed);
    const lessons = all(`SELECT * FROM lessons WHERE date BETWEEN ? AND ? ORDER BY date,time,number`,
      '2000-01-01', '2099-12-31').filter(allowed);
    const week = dateKey(sunday(), -7);
    const attendance = all(`SELECT status,class_id FROM attendance JOIN students ON students.id=attendance.student_id
      WHERE date=?`, week).filter(allowed);
    const counts = { marked: attendance.length, attended: attendance.filter(({ status }) => status !== 'absent').length };
    const feasts = Object.fromEntries(all('SELECT date,title FROM feasts').map(({ date, title }) => [date, title]));
    const notices = all('SELECT id,message,created,seen FROM notices WHERE email=? ORDER BY id DESC LIMIT 50', user.email);
    return json(response, { classes, students, lessons, feasts, notices, counts, week });
  }
  if (path === '/api/notices/read' && method === 'POST') {
    run('UPDATE notices SET seen=1 WHERE email=?', user.email);
    return json(response, { ok: true });
  }
  if (path === '/api/notices' && method === 'GET') {
    return json(response, all('SELECT id,message,created,seen FROM notices WHERE email=? ORDER BY id DESC LIMIT 50', user.email));
  }

  const classRoute = /^\/api\/classes\/([a-z0-9-]+)(?:\/(attendance|scores))?$/.exec(path);
  if (classRoute) {
    const [, id, section] = classRoute;
    if (user.role === 'staff') fail('Ban hành chính quản lý danh sách lớp và lịch giáo lý.', 403);
    if (!ids.includes(id)) fail('Bạn chưa được phân công lớp này.', 403);
    if (!section && method === 'GET') {
      const date = validDate(url.searchParams.get('date'), true);
      const rows = all(`SELECT s.*, a.status, a.reason, g.scores FROM students s
        LEFT JOIN attendance a ON a.student_id=s.id AND a.date=? LEFT JOIN scores g ON g.student_id=s.id
        WHERE s.class_id=? ORDER BY s.name`, date, id);
      return json(response, rows.map((row) => ({ ...row, scores: row.scores ? JSON.parse(row.scores) : Array(5).fill(null) })));
    }
    if (section && method === 'PUT') {
      const { date, entries } = await body(request);
      const roster = studentIds(id);
      if (!Array.isArray(entries) || entries.length > roster.size) fail('Danh sách thay đổi không hợp lệ.');
      if (section === 'attendance') validDate(date, true);
      transaction(() => {
        for (const entry of entries) {
          if (!entry || !roster.has(entry.id)) fail('Học sinh không thuộc lớp đã chọn.');
          if (section === 'attendance') {
            if (entry.status === null) {
              run('DELETE FROM attendance WHERE student_id=? AND date=?', entry.id, date);
              continue;
            }
            if (!['present', 'late', 'absent'].includes(entry.status)) fail('Trạng thái điểm danh không hợp lệ.');
            if (entry.status === 'absent' && !String(entry.reason || '').trim()) fail('Vui lòng nhập lý do cho học sinh vắng mặt.');
            const reason = entry.status === 'absent' ? clean(entry.reason, 500, true) : '';
            run(`INSERT INTO attendance VALUES (?,?,?,?) ON CONFLICT(student_id,date) DO UPDATE SET
              status=excluded.status, reason=excluded.reason`, entry.id, date, entry.status, reason);
          } else {
            if (!Array.isArray(entry.scores) || entry.scores.length !== 5 || entry.scores.some((score) => score !== null &&
              (typeof score !== 'number' || !Number.isFinite(score) || score < 0 || score > 10))) fail('Điểm kiểm tra phải từ 0 đến 10.');
            const exams = entry.exams ?? [0, 1, 2, 3, 4];
            if (!Array.isArray(exams) || !exams.length || exams.length > 5 || exams.some((index) => !Number.isInteger(index) || index < 0 || index > 4)) fail('Cột điểm kiểm tra không hợp lệ.');
            const existing = get('SELECT scores FROM scores WHERE student_id=?', entry.id);
            const scores = existing ? JSON.parse(existing.scores) : Array(5).fill(null);
            for (const index of exams) scores[index] = entry.scores[index];
            run('INSERT INTO scores VALUES (?,?) ON CONFLICT(student_id) DO UPDATE SET scores=excluded.scores', entry.id, JSON.stringify(scores));
          }
        }
      });
      return json(response, { ok: true });
    }
  }

  if (path === '/api/students' && method === 'POST') {
    canManage(user);
    const input = await body(request);
    const name = clean(input.name, 150, true);
    const cls = get('SELECT * FROM classes WHERE id=?', String(input.class_id));
    if (!cls) fail('Lớp không tồn tại.');
    const result = transaction(() => {
      const { lastInsertRowid: id } = run('INSERT INTO students(name,class_id) VALUES (?,?)', name, cls.id);
      const notices = run(`INSERT INTO notices(email,message) SELECT assignments.email,? FROM assignments
        JOIN users USING(email) WHERE class_id=? AND users.role='teacher'`, `Lớp ${cls.name} có học sinh mới: ${name}.`, cls.id);
      return { id, notified: notices.changes };
    });
    return json(response, result, 201);
  }
  if (path === '/api/lessons' && method === 'PUT') {
    canManage(user);
    const input = await body(request);
    const lesson = lessonInput(input);
    transaction(() => {
      if (input.previous) {
        const previous = lessonInput({ ...input.previous, title: lesson.title });
        const changedKey = ['class_id', 'date', 'number'].some((key) => previous[key] !== lesson[key]);
        if (changedKey) {
          if (get('SELECT 1 FROM lessons WHERE class_id=? AND date=? AND number=?', lesson.class_id, lesson.date, lesson.number)) fail('Khung lớp, ngày và buổi số này đã có lịch.');
          run('DELETE FROM lessons WHERE class_id=? AND date=? AND number=?', previous.class_id, previous.date, previous.number);
        }
      }
      saveLesson(lesson);
    });
    return json(response, { ok: true });
  }
  if (path === '/api/feasts' && method === 'PUT') {
    canManage(user);
    const input = await body(request);
    run('INSERT INTO feasts VALUES (?,?) ON CONFLICT(date) DO UPDATE SET title=excluded.title', validDate(input.date, true), clean(input.title, 200, true));
    return json(response, { ok: true });
  }
  if (path === '/api/lessons/template' && method === 'GET') {
    canManage(user);
    const file = await template();
    response.writeHead(200, { 'Content-Type': excelType, 'Content-Disposition': 'attachment; filename="mau-lich-giao-ly.xlsx"' });
    return response.end(file);
  }
  if (path === '/api/lessons/import' && method === 'POST') {
    canManage(user);
    const file = await rawBody(request, 2 * 1024 * 1024);
    const rows = await parseWorkbook(file, fail);
    const classes = new Map(all('SELECT id,name FROM classes').map(({ id, name }) => [folded(name), id]));
    const keys = new Set();
    const lessons = rows.map(({ index, className, ...row }) => {
      try {
        const result = lessonInput({ ...row, class_id: classes.get(folded(className)) });
        const key = `${result.class_id}/${result.date}/${result.number}`;
        if (keys.has(key)) fail('Trùng lớp, ngày và buổi số trong cùng tệp.');
        keys.add(key);
        return result;
      } catch (error) {
        if (error instanceof RequestError) fail(`Dòng ${index}: ${error.message}`);
        throw error;
      }
    });
    transaction(() => lessons.forEach(saveLesson));
    return json(response, { count: lessons.length });
  }
  if (path === '/api/members') {
    if (user.role !== 'admin') fail('Chỉ quản trị viên được cấp quyền thành viên.', 403);
    if (method === 'GET') return json(response, all(`SELECT u.email,u.name,u.role,
      (SELECT group_concat(class_id) FROM assignments a WHERE a.email=u.email) AS classes FROM users u ORDER BY u.name`));
    if (method === 'PUT') {
      const data = await body(request);
      const email = clean(data.email, 254, true).toLowerCase();
      const name = clean(data.name, 150, true);
      const role = data.role;
      if (!/^[^\s@]+@gmail\.com$/.test(email) && !(demo && Object.values(demoUsers).includes(email)) &&
        !(demo && get('SELECT 1 FROM users WHERE email=?', email))) fail('Vui lòng nhập địa chỉ Gmail.');
      if (!['admin', 'staff', 'teacher'].includes(role) || !Array.isArray(data.classes) || data.classes.some((id) => !ids.includes(id))) fail('Quyền hoặc lớp không hợp lệ.');
      if (email === user.email && role !== 'admin') fail('Bạn không thể hạ quyền tài khoản đang đăng nhập.');
      transaction(() => {
        run(`INSERT INTO users(email,name,role) VALUES (?,?,?) ON CONFLICT(email) DO UPDATE SET name=excluded.name,role=excluded.role`, email, name, role);
        run('DELETE FROM assignments WHERE email=?', email);
        if (role === 'teacher') for (const id of new Set(data.classes)) run('INSERT INTO assignments VALUES (?,?)', email, id);
      });
      return json(response, { ok: true });
    }
  }
  fail('Không tìm thấy chức năng.', 404);
}

createServer(async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('X-Frame-Options', 'DENY');
  response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  try {
    const url = new URL(request.url, origin);
    const path = url.pathname;
    if (['POST', 'PUT', 'DELETE'].includes(request.method)) {
      const localOrigin = demo && request.headers['sec-fetch-site'] === 'same-origin';
      if (request.headers.origin !== origin && !localOrigin) fail('Yêu cầu không đến từ trang quản lý.', 403);
    }
    if (path.startsWith('/api/')) return await api(request, response, url);
    if (request.method === 'GET' && ['/auth/google', '/auth/google/callback'].includes(path)) return await google(request, response, url);
    const asset = assets.get(path);
    if (!asset || !['GET', 'HEAD'].includes(request.method)) fail('Không tìm thấy trang.', 404);
    const [file, type] = asset;
    const bytes = await readFile(new URL(`../frontend/${file}`, import.meta.url));
    response.writeHead(200, { 'Content-Type': type });
    response.end(request.method === 'HEAD' ? undefined : bytes);
  } catch (error) {
    if (!(error instanceof RequestError)) console.error(error);
    if (!response.headersSent) json(response, { error: error instanceof RequestError ? error.message : 'Có lỗi khi xử lý yêu cầu.' }, error.status || 500);
    else response.end();
  }
}).listen(port, process.env.HOST || '127.0.0.1', () => {
  console.log(`${demo ? 'Bản dùng thử' : 'Hệ thống'} TNTT Jeanne d’Arc · ${origin}`);
});
