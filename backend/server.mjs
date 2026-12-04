import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { all, get, run, academicDemo, classPreview, demo, demoUsers, parishReview, saveLesson, transaction } from './database.mjs';
import { currentUser, google, googleEnabled, logout, openSession, origin, port, setDemoRole } from './auth.mjs';
import { excelType, parseWorkbook, template } from './workbook.mjs';
import { canGrantAccess, googleEmail, memberRoles } from './members.mjs';
import { dateKey, sunday } from '../frontend/calendar.mjs';
import { academicHttp } from './academic/http.mjs';
import { AcademicError } from './academic/service.mjs';
import { writeAudit } from './academic/repository.mjs';
import { seedAcademic } from './academic/seed.mjs';
import { academicAccounts } from './academic/fixtures.mjs';

const nextPort = demo && process.argv.includes('--next-port');
const listenHost = classPreview || academicDemo || nextPort ? '127.0.0.1' : process.env.HOST || '127.0.0.1';
let requestOrigin = origin;
if (academicDemo && !parishReview) seedAcademic();

const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/app.mjs', ['app.mjs', 'text/javascript; charset=utf-8']],
  ['/api.mjs', ['api.mjs', 'text/javascript; charset=utf-8']],
  ['/academic.mjs', ['academic.mjs', 'text/javascript; charset=utf-8']],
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
  return user.role === 'teacher' ? user.teachingClasses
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
    teacher: clean(value.teacher, 400), assistant: clean(value.assistant, 150),
  };
}
function studentIds(id) {
  return new Set(all('SELECT id FROM students WHERE class_id=?', id).map((student) => student.id));
}

async function api(request, response, url) {
  const path = url.pathname;
  const method = request.method;
  const user = currentUser(request);
  if (user) user.teachingClasses = all(`SELECT a.class_id FROM assignments a JOIN classes c ON c.id=a.class_id
    WHERE a.email=? ORDER BY c.rowid`, user.email).map(({ class_id }) => class_id);
  if (user && academicDemo) user.academicSector = get(`SELECT c.sector_code FROM academic_teachers a
    JOIN academic_classes c ON c.id=a.class_id JOIN academic_years y ON y.id=c.year_id
    WHERE a.email=? ORDER BY y.closed,y.starts_on DESC,c.id LIMIT 1`, user.email)?.sector_code;
  if (path === '/api/session' && method === 'GET') return json(response, { user, demo: demo && !academicDemo, classPreview, googleEnabled,
    academic: !classPreview, academicDemo, parishReview, academicAccounts: academicDemo ? academicAccounts.map(({ email, label }) => ({ email, label })) : [],
    demoRoles: demo && !academicDemo ? Object.keys(demoUsers) : [] });
  if (path === '/api/academic-demo/login' && method === 'POST' && academicDemo) {
    const { email } = await body(request);
    const allowed = parishReview ? academicAccounts.some((account) => account.email === email) : typeof email === 'string' && email.endsWith('@example.test');
    if (!allowed || !get('SELECT 1 FROM users WHERE email=? AND enabled=1', email)) fail('Tài khoản thử không hợp lệ hoặc dữ liệu chưa được nhập.', 401);
    response.setHeader('Set-Cookie', openSession(email));
    return json(response, { ok: true });
  }
  if (path === '/api/class-preview' && method === 'POST' && classPreview) {
    const teacher = get(`SELECT u.email FROM users u JOIN assignments a USING(email)
      WHERE u.role='teacher' AND a.class_id='thieu-3'`);
    if (!teacher) fail('Chưa nhập tài khoản và danh sách lớp Thiếu 3.', 404);
    response.setHeader('Set-Cookie', openSession(teacher.email));
    return json(response, { ok: true });
  }
  if (path === '/api/demo-role' && method === 'POST' && demo && !academicDemo) {
    const { role } = await body(request);
    if (!Object.hasOwn(demoUsers, role)) fail('Vai trò không hợp lệ.');
    setDemoRole(response, role);
    return json(response, { ok: true });
  }
  if (!user) fail('Vui lòng đăng nhập.', 401);
  if (!classPreview && (path === '/api/academic' || path.startsWith('/api/academic/'))) return academicHttp(request, response, url, user, body, json);
  if (!demo && !classPreview && ((method === 'POST' && path === '/api/students') ||
    (method === 'PUT' && /^\/api\/classes\/[a-z0-9-]+\/(attendance|scores)$/.test(path))) &&
    get("SELECT 1 FROM academic_legacy_imports WHERE source='legacy-v1'")) {
    fail('Dữ liệu cũ đã được lưu làm lịch sử. Hãy ghi thay đổi trong mục Hồ sơ giáo lý.', 409);
  }
  if (path === '/api/logout' && method === 'POST') {
    logout(request, response);
    return json(response, { ok: true });
  }
  const ids = classIds(user);
  const allowed = (item) => ids.includes(item.class_id ?? item.id);
  if (path === '/api/overview' && method === 'GET') {
    const classes = all(`SELECT c.*, (SELECT count(*) FROM students s WHERE s.class_id=c.id) AS count
      FROM classes c ORDER BY c.rowid`).filter(allowed);
    const directory = all('SELECT class_id,name FROM class_staff ORDER BY position');
    const teachers = all('SELECT a.class_id,u.name FROM assignments a JOIN users u USING(email) ORDER BY u.name');
    for (const cls of classes) {
      const names = directory.filter(({ class_id }) => class_id === cls.id).map(({ name }) => name);
      if (!demo || !names.length) {
        const assigned = teachers.filter(({ class_id }) => class_id === cls.id).map(({ name }) => name);
        const known = new Set(names.map(folded));
        names.push(...assigned.filter((name) => !known.has(folded(name))));
      }
      cls.teachers = [...new Set(names)].join(', ');
    }
    const students = all('SELECT * FROM students ORDER BY name COLLATE NOCASE').filter(allowed);
    const lessons = all(`SELECT lessons.*, program_imports.label AS program_label FROM lessons
      LEFT JOIN program_imports USING(class_id,date,number) WHERE date BETWEEN ? AND ? ORDER BY date,time,number`,
      '2000-01-01', '2099-12-31').filter(allowed);
    const week = dateKey(sunday(), -7);
    const attendance = all(`SELECT status,class_id FROM attendance JOIN students ON students.id=attendance.student_id
      WHERE date=?`, week).filter(allowed);
    const counts = { marked: attendance.length, attended: attendance.filter(({ status }) => status !== 'absent').length };
    const feasts = Object.fromEntries(all('SELECT date,title FROM feasts').map(({ date, title }) => [date, title]));
    const notices = all('SELECT id,message,created,seen FROM notices WHERE email=? ORDER BY id DESC LIMIT 50', user.email);
    const leadership = all('SELECT position,name FROM parish_leadership ORDER BY rank');
    return json(response, { classes, students, lessons, feasts, notices, counts, week, leadership });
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
    if (user.role === 'staff' && !canGrantAccess(user) && !user.teachingClasses.includes(id)) fail('Bạn chưa được phân công đứng lớp này.', 403);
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
      const notices = run(`INSERT INTO notices(email,message) SELECT email,? FROM assignments WHERE class_id=?`, `Lớp ${cls.name} có học sinh mới: ${name}.`, cls.id);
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
    if (classes.has('hiep')) classes.set('hiep 1', classes.get('hiep'));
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
    if (!canGrantAccess(user)) fail('Bạn cần quyền quản trị để cấp quyền thành viên.', 403);
    if (method === 'GET') return json(response, all(`SELECT u.email,u.name,u.role,u.admin_access,u.enabled,
      (SELECT group_concat(class_id) FROM assignments a WHERE a.email=u.email) AS classes FROM users u ORDER BY u.name`));
    if (method === 'PUT') {
      const data = await body(request);
      const email = clean(data.email, 254, true).toLowerCase();
      const name = clean(data.name, 150, true);
      const role = data.role;
      const admin_access = role === 'staff' && data.admin_access === true ? 1 : 0;
      if (data.enabled !== undefined && typeof data.enabled !== 'boolean') fail('Trạng thái tài khoản không hợp lệ.');
      if (!googleEmail(email)) fail('Vui lòng nhập địa chỉ tài khoản Google.');
      if (!memberRoles.includes(role) || !Array.isArray(data.classes) || data.classes.some((id) => !ids.includes(id))) fail('Quyền hoặc lớp không hợp lệ.');
      if (email === user.email && (data.enabled === false || !canGrantAccess({ role, admin_access }))) fail('Bạn không thể hạ quyền hoặc khóa tài khoản đang đăng nhập.');
      transaction(() => {
        const enabled = Number(data.enabled ?? Boolean(get('SELECT enabled FROM users WHERE email=?', email)?.enabled ?? 1));
        run(`INSERT INTO users(email,name,role,admin_access) VALUES (?,?,?,?)
          ON CONFLICT(email) DO UPDATE SET name=excluded.name,role=excluded.role,admin_access=excluded.admin_access`, email, name, role, admin_access);
        run('UPDATE users SET enabled=? WHERE email=?', enabled, email);
        if (!enabled) run('DELETE FROM sessions WHERE email=?', email);
        run('DELETE FROM assignments WHERE email=?', email);
        for (const id of new Set(data.classes)) run('INSERT INTO assignments VALUES (?,?)', email, id);
        writeAudit(user.email, 'account.update', email, { detail: { role, enabled, admin_access } });
      });
      return json(response, { ok: true });
    }
  }
  fail('Không tìm thấy chức năng.', 404);
}

const server = createServer(async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('X-Frame-Options', 'DENY');
  response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  try {
    if ((classPreview || parishReview) && request.headers.host !== new URL(requestOrigin).host) fail(`Mở bản xem thử trực tiếp từ ${requestOrigin}.`, 403);
    const url = new URL(request.url, requestOrigin);
    const path = url.pathname;
    if (['POST', 'PUT', 'DELETE'].includes(request.method)) {
      const localOrigin = demo && request.headers['sec-fetch-site'] === 'same-origin';
      if (request.headers.origin !== requestOrigin && !localOrigin) fail('Yêu cầu không đến từ trang quản lý.', 403);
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
    const expected = error instanceof RequestError || error instanceof AcademicError;
    if (!expected) console.error(error);
    if (!response.headersSent) json(response, { error: expected ? error.message : 'Có lỗi khi xử lý yêu cầu.' }, expected ? error.status : 500);
    else response.end();
  }
});

function listen(candidate) {
  requestOrigin = nextPort ? `http://localhost:${candidate}` : origin;
  server.listen(candidate, listenHost);
}

let candidate = port;
server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    if (nextPort && candidate < Math.min(port + 10, 65535)) {
      console.log(`Cổng ${candidate} đang bận. Đang thử cổng ${candidate + 1}.`);
      listen(++candidate);
      return;
    }
    console.error(`Cổng ${candidate} đang bận. Hãy mở app đang chạy hoặc dừng tiến trình dùng cổng này trước khi chạy lại.`);
  } else console.error(`Không khởi động được máy chủ: ${error.message}`);
  process.exitCode = 1;
});
server.once('listening', () => {
  if (nextPort) requestOrigin = `http://localhost:${server.address().port}`;
  console.log(`${parishReview ? 'Hồ sơ sổ chủ nhiệm cục bộ' : academicDemo ? 'Hồ sơ giáo lý giả lập' : classPreview ? 'Xem thử Thiếu 3 cục bộ' : demo ? 'Bản dùng thử' : 'Hệ thống'} TNTT Jeanne d’Arc · ${requestOrigin}`);
});
listen(candidate);
