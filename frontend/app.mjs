import { icon } from './icons.mjs';
import { dateKey, dateLabel, feastLabel, sunday, today } from './calendar.mjs';
import { api } from './api.mjs';

const app = document.querySelector('#app');
const dialog = document.querySelector('#dialog');
const toast = document.querySelector('#toast');
const roles = { admin: 'Quản trị viên', priest: 'Cha', staff: 'Ban hành chính', teacher: 'Huynh trưởng' };
const roleLabel = (user) => `${roles[user.role]}${user.role === 'staff' && user.admin_access ? ' · Có quyền quản trị' : ''}`;
const schoolYear = (date) => String(Number(date.slice(0, 4)) - Number(date.slice(5, 7) < '08'));
const schoolYearLabel = (year) => `${year}–${Number(year) + 1}`;
const nav = [
  ['tong-quan', 'home', 'Tổng quan'], ['lop', 'book', 'Lớp của tôi'], ['hoc-sinh', 'users', 'Học sinh của tôi'],
  ['lich', 'calendar', 'Lịch giáo lý'], ['quan-tri', 'shield', 'Quản trị'], ['giao-ly', 'book', 'Hồ sơ giáo lý'],
];
const statuses = { present: ['check', 'Có mặt'], late: ['late', 'Đi trễ'], absent: ['x', 'Vắng mặt'] };
const state = {
  session: null, overview: null, route: [], date: sunday(), scheduleDate: sunday(), scheduleMode: 'week',
  scheduleClass: '', scheduleYear: schoolYear(sunday()), search: '', classFilter: '', rows: [], rowsKey: '',
  changes: new Map(), members: [], sidebar: false,
};
let toastTimer;
let routeRequest = 0;

const escape = (value = '') => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const fold = (value) => value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd');
const manage = () => state.session.user.role !== 'teacher';
const admin = () => ['admin', 'priest'].includes(state.session.user.role) ||
  (state.session.user.role === 'staff' && Boolean(state.session.user.admin_access));
const ownClasses = () => state.session.user.teachingClasses;
const teach = (id) => state.session.user.role !== 'staff' || admin() || (id ? ownClasses().includes(id) : ownClasses().length > 0);
const classById = (id) => state.overview.classes.find((item) => item.id === id);
const count = (value) => new Intl.NumberFormat('vi-VN').format(value);
const abbr = (name) => name.split(/\s+/).slice(-2).map((word) => word[0]).join('').toUpperCase();
const personAvatar = (name, tone = 'accent') => `<span class="avatar ${tone}" aria-hidden="true">${escape(abbr(name))}</span>`;
const fullDate = (date) => date === sunday(date)
  ? `Chúa nhật, ${dateLabel(date, { day: '2-digit', month: 'long', year: 'numeric' })}`
  : dateLabel(date, { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
const shortDate = (date) => dateLabel(date, { day: '2-digit', month: '2-digit', year: 'numeric' });
const isClassDetail = () => state.route[0] === 'lop' && Boolean(classById(state.route[1])) && teach(state.route[1]);
const isScores = () => state.route[2] === 'diem-so';
const weekLessons = () => state.overview.lessons.filter(({ date }) => date === sunday());
const tone = (id = '') => ({ chi: 'rose', au: 'green', thieu: 'blue', nghia: 'gold', hiep: 'brown', du: 'red' }[id.split('-')[0]] || 'accent');
const tile = (symbol, color = 'accent') => `<span class="icon-tile ${color}">${icon(symbol)}</span>`;
const logo = () => `<span class="logo-mark">${icon('cross')}</span><span class="brand-text"><strong>TNTT Jeanne d’Arc</strong><small>GIÁO XỨ JEANNE D’ARC</small></span>`;
const button = (label, symbol, action, type = 'secondary') => `<button class="btn ${type}" type="button" data-action="${action}">${symbol ? icon(symbol) : ''}${label}</button>`;
const empty = (label, symbol = 'file') => `<div class="empty">${tile(symbol)}<p>${label}</p></div>`;
const link = (label, symbol, href, type = 'secondary') => `<a class="btn ${type}" href="${href}">${symbol ? icon(symbol) : ''}${label}</a>`;

function tell(message, error = false) {
  clearTimeout(toastTimer);
  toast.hidden = false;
  toast.classList.toggle('error', error);
  toast.replaceChildren(document.createTextNode(message));
  toastTimer = setTimeout(() => { toast.hidden = true; }, 4800);
}

function setDialog(title, content) {
  dialog.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${title}</h2><button type="button" class="icon-button" data-action="close" aria-label="Đóng">${icon('x')}</button></div>${content}`;
  if (!dialog.open) dialog.showModal();
}

function modalForm(type, fields, label = 'Lưu thay đổi') {
  return `<form data-form="${type}" class="modal-form">${fields}<p class="form-error" role="alert" hidden></p><div class="dialog-actions">${button('Hủy', '', 'close')}<button class="btn primary" type="submit">${label}</button></div></form>`;
}

function field(label, name, value = '', { type = 'text', required = false, length = 200 } = {}) {
  return `<label class="field"><span>${label}</span><input type="${type}" name="${name}" value="${escape(value)}" maxlength="${length}" ${required ? 'required' : ''}></label>`;
}

function selectClass(selected, placeholder = 'Chọn lớp') {
  return `<option value="" ${selected ? '' : 'selected'}>${placeholder}</option>${state.overview.classes.map((cls) => `<option value="${cls.id}" ${selected === cls.id ? 'selected' : ''}>${escape(cls.name)}</option>`).join('')}`;
}

function refreshNoticesIndicator() {
  const indicator = app.querySelector('.notice-dot');
  if (indicator) indicator.hidden = !state.overview.notices.some(({ seen }) => !seen);
}

function shell(content) {
  const [page = 'tong-quan'] = state.route;
  const current = nav.find(([id]) => id === page) ?? nav[0];
  const { user, demo, classPreview, staticDemo, academic, academicDemo, parishReview } = state.session;
  const preferredClass = page === 'lop' && ownClasses().includes(state.route[1]) ? state.route[1] : ownClasses()[0] || user.academicSector;
  document.documentElement.dataset.theme = preferredClass ? tone(preferredClass) : 'leadership';
  app.innerHTML = `<div class="layout">
    <button class="mobile-scrim ${state.sidebar ? 'visible' : ''}" data-action="menu" aria-label="Đóng trình đơn"></button>
    <aside class="sidebar ${state.sidebar ? 'expanded' : ''}" aria-label="Điều hướng">
      <a href="${parishReview ? '#giao-ly' : '#tong-quan'}" class="brand" aria-label="TNTT Jeanne d’Arc · Trang chủ">${logo()}</a>
      <nav class="nav-list" aria-label="Quản lý giáo lý">
        <p class="nav-label">QUẢN LÝ GIÁO LÝ</p>
        ${parishReview ? '' : nav.slice(0, 4).map(([id, symbol, label]) => navLink(id, symbol, label, page)).join('')}
        ${academic ? navLink(...nav[5], page) : ''}
        ${manage() ? `<p class="nav-label secondary-label">HỆ THỐNG</p>${navLink(...nav[4], page)}` : ''}
      </nav>
      <div class="sidebar-bottom">
        ${demo || classPreview || academicDemo ? `<div class="demo-label"><span></span>${parishReview ? 'Sổ chủ nhiệm · Cục bộ' : classPreview && !staticDemo ? 'Xem thử cục bộ' : 'Dữ liệu dùng thử'}</div>` : ''}
        <button class="account" data-action="account">${personAvatar(user.name)}<span><strong>${escape(user.name)}</strong><small>${roleLabel(user)}</small></span>${icon('down')}</button>
      </div>
    </aside>
    <div class="workspace">
      <header class="topbar"><div class="breadcrumb"><button class="icon-button mobile-menu" data-action="menu" aria-label="Mở trình đơn" aria-expanded="${state.sidebar}">${icon('menu')}</button>
        <span class="breadcrumb-root">Không gian quản lý</span>${icon('right', 'breadcrumb-separator')}<strong>${current[2]}</strong></div>
        <div class="header-actions"><span class="header-date">${icon('calendar')}${escape(fullDate(today()))}</span>
          <button class="icon-button notice-button" data-action="notices" aria-label="Thông báo">${icon('bell')}<span class="notice-dot" hidden></span></button>
          <button class="header-avatar" data-action="account" aria-label="Tài khoản">${personAvatar(user.name)}</button>
        </div>
      </header>
      <main class="main" id="main">${content}</main>
    </div>
  </div>`;
  refreshNoticesIndicator();
}

function navLink(id, symbol, label, current) {
  return `<a class="nav-link ${id === current ? 'active' : ''}" href="#${id}" ${id === current ? 'aria-current="page"' : ''}>${icon(symbol)}${label}</a>`;
}

function intro(title, description, action = '') {
  return `<div class="page-heading"><div><h1>${title}</h1><p>${description}</p></div>${action ? `<div class="heading-actions">${action}</div>` : ''}</div>`;
}

function stat(symbol, color, title, value, detail) {
  return `<article class="stat panel"><div class="stat-label">${tile(symbol, color)}<span>${title}</span></div><strong>${value}</strong><small>${detail}</small></article>`;
}

function home() {
  const data = state.overview;
  const date = sunday();
  const owns = (lesson) => ownClasses().includes(lesson.class_id);
  const upcoming = weekLessons().sort((a, b) => Number(owns(b)) - Number(owns(a)));
  const firstClass = ownClasses()[0] || (teach() ? upcoming[0]?.class_id || data.classes[0]?.id : undefined);
  const feast = data.feasts[date] || feastLabel(date);
  const attendance = data.counts.marked ? `${count(Math.round(data.counts.attended / data.counts.marked * 100))}%` : '—';
  return `${intro(`Chào ${escape(state.session.user.name)}!`, 'Theo dõi lớp học, điểm danh và lịch giáo lý của giáo xứ.')}
    <section class="hero" aria-labelledby="hero-title">
      <div class="hero-content"><span class="hero-kicker">${icon('spark')} CHÚA NHẬT TUẦN NÀY</span>
      <h2 id="hero-title">${escape(feast)}</h2>
      <p>${icon('calendar')} ${escape(fullDate(date))}</p>
      ${link('Xem lịch giáo lý', 'book', '#lich', 'hero-button')}</div>
    </section>
    <section class="stats" aria-label="Thống kê giáo lý">
      ${stat('book', 'accent', manage() ? 'Lớp giáo lý' : 'Lớp phụ trách', count(data.classes.length), manage() ? 'Các lớp trong hệ thống' : 'Các lớp được phân công')}
      ${stat('users', 'gold', 'Tổng số học sinh', count(data.students.length), 'Trong các lớp bạn có quyền xem')}
      ${stat('attendance', 'green', 'Tỷ lệ đi học', attendance, `Tuần trước · ${shortDate(data.week)}`)}
    </section>
    <div class="home-grid">
      <section class="panel lesson-panel">
        <div class="section-head"><div><h2>Bài học Chúa nhật</h2><p>${escape(fullDate(date))}</p></div><a href="#lich" class="text-link">Xem tất cả ${icon('right')}</a></div>
        ${upcoming.length ? `<div class="lesson-list">${upcoming.slice(0, 4).map(lessonRow).join('')}</div>` : empty('Các lớp của bạn chưa có bài học cho Chúa nhật này.', 'calendar')}
      </section>
      <section class="panel quick-panel"><div class="section-head"><div><h2>Thao tác nhanh</h2></div></div>
        ${teach() && firstClass ? quick('attendance', 'accent', 'Điểm danh', 'Ghi nhận chuyên cần theo tuần', `#lop/${firstClass}`) : ''}
        ${teach() && firstClass ? quick('chart', 'gold', 'Nhập điểm kiểm tra', 'Cập nhật 5 cột điểm', `#lop/${firstClass}/diem-so`) : ''}
        ${!teach() ? quick('upload', 'accent', 'Nhập lịch Excel', 'Cập nhật chương trình giáo lý', '', 'import') : ''}
        ${manage() ? quick('plus', 'green', 'Thêm học sinh', 'Ghi danh vào lớp giáo lý', '', 'student') : quick('calendar', 'green', 'Xem lịch giáo lý', 'Xem bài học và người dạy', '#lich')}
      </section>
    </div>`;
}

function quick(symbol, color, title, description, href, action) {
  const trigger = action ? `button type="button" data-action="${action}"` : `a href="${href}"`;
  return `<${trigger} class="quick-item">${tile(symbol, color)}<span><strong>${title}</strong><small>${description}</small></span>${icon('right', 'quick-arrow')}</${action ? 'button' : 'a'}>`;
}

function lessonKey(lesson) { return `${lesson.class_id}/${lesson.date}/${lesson.number}`; }
const lessonLabel = (lesson) => lesson.program_label || `Buổi ${lesson.number}`;
const lessonStaff = (lesson) => lesson.teacher || (/^(nghi|khong hoc|khong sinh hoat)\b/.test(fold(lesson.title)) ? '—' : 'Chưa phân công buổi này');

function lessonRow(lesson) {
  const cls = classById(lesson.class_id);
  return `<button class="lesson-row" type="button" data-action="lesson-view" data-key="${lessonKey(lesson)}">
    ${tile('book', tone(cls.id))}<span class="lesson-main"><small>${escape(cls.name)} · ${escape(lessonLabel(lesson))}</small><strong>${escape(lesson.title)}</strong><span>${escape(lessonStaff(lesson))}</span></span>
    <span class="lesson-time">${icon('clock')}${escape(lesson.time || 'Chưa có giờ')}</span>${icon('right', 'quick-arrow')}</button>`;
}

function classesPage() {
  const classes = state.overview.classes;
  const groups = [...new Set(classes.map(({ sector }) => sector))];
  return `${intro('Lớp của tôi', teach() ? 'Chọn lớp để điểm danh theo tuần hoặc nhập điểm kiểm tra.' : 'Xem các lớp và ghi danh học sinh.')}
    ${groups.length ? groups.map((sector) => `<section class="class-group"><h2>${escape(sector)}</h2><div class="class-grid">
      ${classes.filter((cls) => cls.sector === sector).map((cls) => `<article class="panel class-card">
      <div class="class-card-head">${tile('book', tone(cls.id))}<div><h3>${escape(cls.name)}</h3><p>${cls.count} học sinh</p></div></div>
      <p class="class-teachers">${icon('user')}${escape(cls.teachers || 'Chưa phân công huynh trưởng')}</p>
      <div class="class-actions">${teach(cls.id) ? `${link('Điểm danh', 'attendance', `#lop/${cls.id}`, 'primary')}${link('Điểm số', 'chart', `#lop/${cls.id}/diem-so`)}`
    : `<button class="btn primary" data-action="student" data-key="${cls.id}">${icon('plus')} Thêm học sinh</button>`}</div>
      </article>`).join('')}</div></section>`).join('') : empty('Bạn chưa được phân công lớp.', 'book')}`;
}

function searchBox(value, label, id) {
  return `<label class="search-box">${icon('search')}<input type="search" id="${id}" placeholder="${label}" aria-label="${label}" value="${escape(value)}" autocomplete="off"></label>`;
}

function studentsPage() {
  return `${intro('Học sinh của tôi', 'Tìm học sinh theo họ tên hoặc lớp giáo lý.', manage() ? button('Thêm học sinh', 'plus', 'student', 'primary') : '')}
    <section class="panel list-panel"><div class="list-toolbar">${searchBox(state.search, 'Tìm theo họ tên', 'student-search')}
    <label class="select-wrap"><span class="sr-only">Lọc theo lớp</span><select id="student-class">${selectClass(state.classFilter, 'Tất cả lớp')}</select></label></div>
    <div id="student-results">${studentResults()}</div></section>`;
}

function studentResults() {
  const search = fold(state.search.trim());
  const results = state.overview.students.filter(({ name, class_id }) => fold(name).includes(search) && (!state.classFilter || state.classFilter === class_id));
  results.sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  return results.length ? `<div class="table-scroll"><table class="data-table student-table"><thead><tr><th>Họ và tên</th><th>Lớp</th><th><span class="sr-only">Thao tác</span></th></tr></thead>
    <tbody>${results.map(({ name, class_id }) => `<tr><th scope="row"><span class="student-name">${personAvatar(name, tone(class_id))}${escape(name)}</span></th>
      <td><span class="pill ${tone(class_id)}">${escape(classById(class_id).name)}</span></td><td>${teach(class_id) ? `<a href="#lop/${class_id}" class="text-link">Xem lớp ${icon('right')}</a>` : ''}</td></tr>`).join('')}</tbody></table></div>`
    : empty('Không tìm thấy học sinh phù hợp.', 'users');
}

function dateControls(date, key) {
  return `<div class="date-controls"><button class="icon-button" data-action="${key}-back" aria-label="Tuần trước">${icon('left')}</button>
    <label class="date-picker"><span class="date-face" aria-hidden="true">${shortDate(date)}${icon('calendar')}</span><input type="date" id="${key}-date" aria-label="Chọn ngày" min="2000-01-01" max="2099-12-31" value="${date}"></label>
    <button class="icon-button" data-action="${key}-next" aria-label="Tuần sau">${icon('right')}</button></div>`;
}

function classPage() {
  const cls = classById(state.route[1]);
  const scores = isScores();
  const key = `${cls.id}/${state.date}`;
  const rows = state.rowsKey === key ? state.rows : null;
  const title = scores ? 'Điểm kiểm tra' : 'Điểm danh theo tuần';
  return `<a href="#lop" class="text-link back-link">${icon('left')} Lớp của tôi</a>
    ${intro(`Lớp ${escape(cls.name)}`, `${cls.count} học sinh · ${escape(cls.teachers || 'Chưa phân công huynh trưởng')}`, manage() ? button('Thêm học sinh', 'plus', 'student') : '')}
    <div class="tabs" aria-label="Quản lý lớp"><a class="${scores ? '' : 'selected'}" href="#lop/${cls.id}">${icon('attendance')}Điểm danh</a><a class="${scores ? 'selected' : ''}" href="#lop/${cls.id}/diem-so">${icon('chart')}Điểm số</a></div>
    <section class="panel list-panel"><div class="list-toolbar"><div><h2>${title}</h2><p>${scores ? 'Thang điểm 0–10. Có thể để trống nếu chưa kiểm tra.' : escape(fullDate(state.date))}</p></div>
    ${scores ? '' : dateControls(state.date, 'attendance')}</div>
    ${scores ? '' : `<div class="attendance-legend">${Object.entries(statuses).map(([key, [symbol, label]]) => `<span class="legend-item ${key}">${icon(symbol)}${label}</span>`).join('')}</div>`}
    ${rows ? (rows.length ? classTable(rows, scores) : empty('Lớp chưa có học sinh.', 'users')) : '<p class="loading">Đang tải danh sách…</p>'}
    <div class="list-footer"><span id="changed-count">${state.changes.size ? `${state.changes.size} học sinh có thay đổi` : ''}</span><button type="button" class="btn primary" id="save-class" data-action="save-class" ${state.changes.size ? '' : 'disabled'}>${icon('check')} Lưu ${scores ? 'điểm số' : 'điểm danh'}</button></div></section>`;
}

function classTable(rows, scores) {
  const exams = Array.from({ length: 5 }, (_, i) => i + 1);
  return `<div class="table-scroll"><table class="data-table ${scores ? 'score-table' : 'attendance-table'}"><thead><tr><th>Họ và tên</th>
    ${scores ? exams.map((number) => `<th>Kiểm tra ${number}</th>`).join('') : '<th>Trạng thái</th><th>Lý do vắng</th>'}</tr></thead>
    <tbody>${rows.map((original) => {
      const row = state.changes.get(original.id) || original;
      return `<tr data-student="${row.id}"><th scope="row"><span class="student-name">${personAvatar(row.name, tone(row.class_id))}${escape(row.name)}</span></th>
        ${scores ? exams.map((number) => `<td><input class="score-input" type="text" inputmode="decimal" maxlength="6" data-exam="${number - 1}" value="${escape(row.scores[number - 1])}" aria-label="Kiểm tra ${number} · ${escape(row.name)}" placeholder="—"></td>`).join('') : `<td>${statusChoices(row)}</td><td class="reason-cell">${reasonInput(row)}</td>`}</tr>`;
    }).join('')}</tbody></table></div>`;
}

function statusChoices(row) {
  return `<div class="status-controls" role="group" aria-label="Điểm danh ${escape(row.name)}">${Object.entries(statuses).map(([key, [symbol, label]]) =>
    `<button class="status ${key} ${row.status === key ? 'active' : ''}" type="button" data-action="status" data-status="${key}" aria-pressed="${row.status === key}" aria-label="${label}" title="${label}">${icon(symbol)}</button>`).join('')}</div>`;
}

function reasonInput(row) {
  return row.status === 'absent' ? `<input class="reason-input" type="text" value="${escape(row.reason)}" aria-label="Lý do vắng của ${escape(row.name)}" maxlength="500" placeholder="Nhập lý do vắng" required>` : '<span class="muted">—</span>';
}

function schedulePage() {
  const weekEnd = state.scheduleDate;
  const weekStart = dateKey(weekEnd, -6);
  const lessons = state.overview.lessons.filter((lesson) =>
    (!state.scheduleClass || state.scheduleClass === lesson.class_id) && (state.scheduleMode === 'year'
      ? schoolYear(lesson.date) === state.scheduleYear : lesson.date >= weekStart && lesson.date <= weekEnd));
  const years = [...new Set([schoolYear(sunday()), state.scheduleYear, ...state.overview.lessons.map(({ date }) => schoolYear(date))])].sort();
  return `${intro('Lịch giáo lý', 'Xem bài học, nội dung chuẩn bị và huynh trưởng phụ trách từng buổi.', manage() ? `${button('Nhập Excel', 'upload', 'import')}${button('Thêm buổi học', 'plus', 'lesson-new', 'primary')}` : '')}
    <section class="panel list-panel"><div class="list-toolbar schedule-toolbar">
      <div class="segment" aria-label="Chế độ lịch"><button data-action="schedule-week" aria-pressed="${state.scheduleMode === 'week'}">Theo tuần</button><button data-action="schedule-year" aria-pressed="${state.scheduleMode === 'year'}">Cả năm học</button></div>
      ${state.scheduleMode === 'week' ? dateControls(weekEnd, 'schedule') : `<label class="select-wrap"><span class="sr-only">Năm học</span><select id="schedule-year">${years.map((year) => `<option value="${year}" ${year === state.scheduleYear ? 'selected' : ''}>${schoolYearLabel(year)}</option>`).join('')}</select></label>`}
      <label class="select-wrap"><span class="sr-only">Lọc theo lớp</span><select id="schedule-class">${selectClass(state.scheduleClass, 'Tất cả lớp')}</select></label>
    </div><div class="schedule-range">${state.scheduleMode === 'week' ? `${shortDate(weekStart)} – ${shortDate(weekEnd)}` : `Năm học ${schoolYearLabel(state.scheduleYear)}`}<span>${lessons.length} mục lịch</span></div>
    ${lessons.length ? `<div class="table-scroll"><table class="data-table schedule-table"><thead><tr><th>Buổi</th><th>Ngày và giờ</th><th>Lớp</th><th>Bài học</th><th>Nội dung</th><th>Việc chuẩn bị</th><th>Huynh trưởng</th><th>Trợ giảng</th></tr></thead>
      <tbody>${lessons.map((lesson) => `<tr><td>${escape(lessonLabel(lesson))}</td><td><strong>${shortDate(lesson.date)}</strong><br>${escape(lesson.time || '—')}</td><td><span class="pill ${tone(lesson.class_id)}">${escape(classById(lesson.class_id).name)}</span></td>
      <th scope="row"><button class="text-link lesson-title" data-action="lesson-view" data-key="${lessonKey(lesson)}">${escape(lesson.title)}</button></th>
      <td>${escape(lesson.description || '—')}</td><td>${escape(lesson.tasks || '—')}</td><td>${escape(lessonStaff(lesson))}</td><td>${escape(lesson.assistant || '—')}</td></tr>`).join('')}</tbody></table></div>
      <div class="schedule-mobile lesson-list">${lessons.map((lesson) => `<div class="mobile-lesson"><p>${shortDate(lesson.date)}</p>${lessonRow(lesson)}</div>`).join('')}</div>`
      : empty('Chưa có buổi học trong khoảng thời gian đã chọn.', 'calendar')}</section>`;
}

function adminPage() {
  return `${intro('Quản trị', 'Quản lý danh sách học sinh, chương trình giáo lý và quyền truy cập.')}
    ${state.session.parishReview ? link('Mở hồ sơ theo năm giáo lý', 'book', '#giao-ly') : `<div class="admin-grid">
      <article class="panel admin-card">${tile('users', 'green')}<h2>Ghi danh học sinh</h2><p>Thêm học sinh vào lớp và thông báo cho huynh trưởng phụ trách.</p>${button('Thêm học sinh', 'plus', 'student', 'primary')}</article>
      <article class="panel admin-card">${tile('book')}<h2>Chương trình giáo lý</h2><p>Nhập lịch học cả năm bằng Excel hoặc sửa từng buổi trong lịch.</p>${button('Nhập lịch Excel', 'upload', 'import')}</article>
      <article class="panel admin-card">${tile('cross', 'gold')}<h2>Lịch phụng vụ</h2><p>Cập nhật tên lễ cho Chúa nhật để hiển thị trên trang chủ.</p>${button('Cập nhật tên lễ', 'edit', 'feast')}</article>
    </div>`}
    ${state.overview.leadership.length ? `<section class="panel list-panel members"><div class="list-toolbar"><h2>Ban điều hành xứ đoàn</h2></div><dl class="leadership-list">${state.overview.leadership.map(({ position, name }) => `<div><dt>${escape(position)}</dt><dd>${escape(name)}</dd></div>`).join('')}</dl></section>` : ''}
    ${admin() ? `<section class="panel list-panel members"><div class="list-toolbar"><div><h2>Thành viên</h2><p>${state.session.parishReview ? 'Quyền tài khoản thử. Phân công lớp theo năm trong Hồ sơ giáo lý.' : 'Cấp quyền tài khoản Google và phân công lớp.'}</p></div>${state.session.parishReview ? '' : button('Cấp quyền', 'plus', 'member-new', 'primary')}</div>
      ${state.members.length ? `<div class="table-scroll"><table class="data-table"><thead><tr><th>Thành viên</th><th>Vai trò</th><th>Lớp phụ trách</th><th><span class="sr-only">Thao tác</span></th></tr></thead>
      <tbody>${state.members.map((member, index) => `<tr><th scope="row">${escape(member.name)}<small class="member-email">${escape(member.email)}</small></th><td>${roleLabel(member)}</td>
      <td>${escape(member.classes?.split(',').map((id) => classById(id)?.name).filter(Boolean).join(', ') || '—')}</td><td><button class="text-link" data-action="member-edit" data-key="${index}">Sửa quyền</button></td></tr>`).join('')}</tbody></table></div>` : empty('Chưa có thành viên.')}</section>` : ''}`;
}

function loginPage() {
  delete document.documentElement.dataset.theme;
  const { classPreview, googleEnabled, staticDemo, academicDemo, parishReview, academicAccounts } = state.session;
  const error = new URLSearchParams(location.search).get('dang-nhap');
  const errors = { 'chua-cap-quyen': 'Tài khoản này chưa được xác thực hoặc cấp quyền. Hãy liên hệ quản trị viên giáo xứ.', 'thu-lai': 'Chưa hoàn tất đăng nhập. Vui lòng thử lại.' };
  const googleMark = `<svg class="google-mark" viewBox="0 0 48 48" width="21" height="21" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.24 5.48-4.76 7.18l7.73 6C44.42 38.04 46.98 31.86 46.98 24.55z"/><path fill="#FBBC05" d="M10.53 28.59a14.41 14.41 0 0 1 0-9.18l-7.98-6.19a24 24 0 0 0 0 21.56l7.98-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.91-5.8l-7.73-6c-2.15 1.45-4.92 2.3-8.18 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>`;
  const signIn = academicDemo ? `<form data-form="academic-login" class="modal-form"><label class="field">Tài khoản thử
      <select name="email">${academicAccounts.map(({ email, label }) => `<option value="${escape(email)}">${escape(label)}</option>`).join('')}</select></label>
      <button type="submit" class="btn primary">Vào bản thử localhost</button><p class="form-error" role="alert" hidden></p></form>`
    : classPreview ? button('Mở lớp Thiếu 3', 'book', 'class-preview', 'primary') : googleEnabled
    ? `<a class="google-button" href="/auth/google">${googleMark}Đăng nhập bằng Google</a>`
    : `<button class="google-button" type="button" disabled>${googleMark}Đăng nhập bằng Google</button>`;
  app.innerHTML = `<main class="login"><div class="login-art" aria-hidden="true"></div>
    <section class="login-box" aria-labelledby="login-title"><div class="login-card"><div class="brand login-brand">${logo()}</div>
    <h1 id="login-title">${classPreview ? 'Xem thử lớp Thiếu 3' : 'Đăng nhập'}</h1><p>${parishReview ? 'Bản xem cục bộ từ sổ chủ nhiệm và chương trình học.' : academicDemo ? 'Thử nghiệp vụ theo năm với dữ liệu giả lập.' : staticDemo ? 'Xem lịch, điểm danh và nhập điểm với dữ liệu minh họa.' : classPreview ? 'Xem danh sách và thử điểm danh trong bản sao trên máy này.' : 'Dùng tài khoản Google đã được Giáo xứ Jeanne d’Arc cấp quyền.'}</p>
    ${signIn}
    ${errors[error] ? `<p role="alert" class="form-error">${errors[error]}</p>` : ''}
    ${academicDemo || classPreview || googleEnabled ? '' : '<p class="login-status">Đăng nhập Google đang chờ cấu hình.</p>'}</div></section></main>`;
}

function render() {
  if (!state.session.user) return loginPage();
  const [page] = state.route;
  if (page === 'giao-ly' && state.session.academic) {
    shell('<section class="academic" id="academic-workspace"><p role="status">Đang tải hồ sơ giáo lý…</p></section>');
    const root = app.querySelector('#academic-workspace');
    import('./academic.mjs').then(({ mountAcademic }) => mountAcademic(root)).catch((error) => { root.textContent = error.message; });
    return;
  }
  if (page === 'lop') return shell(isClassDetail() ? classPage() : classesPage());
  if (page === 'hoc-sinh') return shell(studentsPage());
  if (page === 'lich') return shell(schedulePage());
  if (page === 'quan-tri' && manage()) return shell(adminPage());
  return shell(home());
}

async function loadOverview() {
  state.overview = await api('overview');
  if (admin() && state.route[0] === 'quan-tri') state.members = await api('members');
}

async function loadRows() {
  const id = state.route[1];
  const date = state.date;
  const request = ++routeRequest;
  const rows = await api(`classes/${id}?date=${date}`);
  if (request !== routeRequest || !isClassDetail() || state.route[1] !== id || state.date !== date) return;
  state.rows = rows.sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  state.rowsKey = `${id}/${date}`;
  render();
}

function leaveChanges() {
  if (state.changes.size && !confirm('Bạn có thay đổi chưa lưu. Rời màn hình này?')) return false;
  state.changes.clear();
  return true;
}

async function readRoute(guard = true) {
  const previous = state.route;
  let next = location.hash.slice(1).split('/').filter(Boolean);
  if (!next.length && state.session.academicDemo && state.session.user) next = ['giao-ly'];
  if (state.session.parishReview && state.session.user && !['giao-ly', 'quan-tri'].includes(next[0])) next = ['giao-ly'];
  if (state.session.user && !manage() && next[0] === 'quan-tri') {
    next = [state.session.parishReview ? 'giao-ly' : 'tong-quan'];
    history.replaceState(null, '', `#${next[0]}`);
  }
  if (guard && previous.join('/') !== next.join('/') && !leaveChanges()) {
    history.replaceState(null, '', `#${previous.join('/')}`);
    return;
  }
  state.route = next;
  state.sidebar = false;
  routeRequest++;
  if (previous[1] !== next[1]) state.date = sunday();
  if (state.session.user && admin() && next[0] === 'quan-tri') state.members = await api('members');
  render();
  window.scrollTo(0, 0);
  if (state.session.user && isClassDetail() && state.rowsKey !== `${state.route[1]}/${state.date}`) await loadRows();
}

function changed(row, original) {
  const different = isScores() ? row.scores.some((score, i) => String(score ?? '') !== String(original.scores[i] ?? ''))
    : row.status !== original.status || (row.reason || '') !== (original.reason || '');
  if (different) state.changes.set(row.id, row);
  else state.changes.delete(row.id);
  app.querySelector('#save-class').disabled = !state.changes.size;
  app.querySelector('#changed-count').textContent = state.changes.size ? `${state.changes.size} học sinh có thay đổi` : '';
}

function editRow(element, update) {
  const rowEl = element.closest('[data-student]');
  const original = state.rows.find(({ id }) => id === Number(rowEl.dataset.student));
  const row = structuredClone(state.changes.get(original.id) || original);
  update(row, rowEl, original);
  changed(row, original);
}

async function saveClass(trigger) {
  const scores = isScores();
  const entries = [];
  for (const row of state.changes.values()) {
    if (scores) {
      const values = row.scores.map((score) => String(score ?? '').trim().replace(',', '.'));
      const invalid = values.findIndex((value) => value !== '' && (!/^\d{1,2}(?:\.\d+)?$/.test(value) || Number(value) > 10));
      if (invalid !== -1) {
        app.querySelector(`[data-student="${row.id}"] [data-exam="${invalid}"]`).focus();
        throw new Error('Điểm kiểm tra phải nằm trong khoảng từ 0 đến 10.');
      }
      const original = state.rows.find(({ id }) => id === row.id);
      const newScores = values.map((value) => value === '' ? null : Number(value));
      const exams = newScores.flatMap((score, index) => score === original.scores[index] ? [] : [index]);
      if (exams.length) entries.push({ id: row.id, scores: newScores, exams });
    } else {
      if (row.status === 'absent' && !row.reason?.trim()) {
        app.querySelector(`[data-student="${row.id}"] .reason-input`).focus();
        throw new Error('Hãy nhập lý do cho tất cả học sinh vắng mặt.');
      }
      entries.push({ id: row.id, status: row.status, reason: row.reason || '' });
    }
  }
  trigger.disabled = true;
  const main = app.querySelector('main');
  main.inert = true;
  try {
    await api(`classes/${state.route[1]}/${scores ? 'scores' : 'attendance'}`, { method: 'PUT', json: { date: state.date, entries } });
    state.changes.clear();
    await Promise.all([loadOverview(), loadRows()]);
    tell(scores ? 'Đã lưu điểm kiểm tra.' : 'Đã lưu điểm danh.');
  } finally {
    main.inert = false;
    trigger.disabled = !state.changes.size;
  }
}

async function changeDate(type, target) {
  if (!target || target < '2000-01-01' || target > '2099-12-31' || !Number.isFinite(Date.parse(target)) || sunday(target) > '2099-12-31') return render();
  if (type === 'schedule') {
    state.scheduleDate = sunday(target);
    return render();
  }
  const date = sunday(target);
  if (date === state.date || !leaveChanges()) return render();
  state.date = date;
  render();
  await loadRows();
}

function studentDialog(selected) {
  setDialog('Thêm học sinh', modalForm('student', `${field('Họ và tên học sinh', 'name', '', { required: true, length: 150 })}
    <label class="field"><span>Lớp giáo lý</span><span class="select-wrap"><select name="class_id" required>${selectClass(selected || (isClassDetail() ? state.route[1] : ''))}</select></span></label>`, 'Thêm học sinh'));
}

function lessonDialog(lesson) {
  const area = (label, name) => `<label class="field"><span>${label}</span><textarea name="${name}" rows="3" maxlength="4000">${escape(lesson?.[name])}</textarea></label>`;
  const previous = lesson ? `<input type="hidden" name="previous" value="${lessonKey(lesson)}">` : '';
  const classId = lesson?.class_id || state.scheduleClass;
  const teachers = lesson ? lesson.teacher : classById(classId)?.teachers || '';
  setDialog(lesson ? 'Sửa buổi học' : 'Thêm buổi học', modalForm('lesson', `${previous}
    <div class="form-grid"><label class="field"><span>Lớp giáo lý</span><span class="select-wrap"><select name="class_id" required>${selectClass(classId)}</select></span></label>
    <label class="field"><span>Buổi số</span><input type="number" name="number" min="1" max="999" value="${lesson?.number || ''}" required></label>
    ${field('Ngày học', 'date', lesson?.date || state.scheduleDate, { type: 'date', required: true })}
    ${field('Giờ học', 'time', lesson?.time, { length: 40 })}</div>
    ${field('Tên bài học', 'title', lesson?.title, { required: true })}${area('Nội dung', 'description')}${area('Việc chuẩn bị', 'tasks')}
    <label class="field"><span>Huynh trưởng đứng lớp</span><textarea name="teacher" rows="2" maxlength="400">${escape(teachers)}</textarea><small class="muted">Ngăn cách tên bằng dấu phẩy. Xóa tên người vắng để cập nhật buổi này.</small></label>
    ${field('Trợ giảng', 'assistant', lesson?.assistant, { length: 150 })}`, 'Lưu buổi học'));
  dialog.querySelector('[name="teacher"]').dataset.suggested = teachers;
}

function viewLesson(lesson) {
  const cls = classById(lesson.class_id);
  setDialog(escape(lesson.title), `<div class="lesson-details"><p class="detail-meta"><span class="pill ${tone(cls.id)}">${escape(cls.name)} · ${escape(lessonLabel(lesson))}</span><span>${icon('calendar')}${shortDate(lesson.date)}</span><span>${icon('clock')}${escape(lesson.time || 'Chưa có giờ')}</span></p>
  <dl><div><dt>Người dạy buổi này</dt><dd>${escape(lessonStaff(lesson))}</dd></div><div><dt>Nhóm phụ trách lớp</dt><dd>${escape(cls.teachers || '—')}</dd></div><div><dt>Trợ giảng</dt><dd>${escape(lesson.assistant || '—')}</dd></div>
  <div><dt>Nội dung bài học</dt><dd>${escape(lesson.description || '—')}</dd></div><div><dt>Việc chuẩn bị</dt><dd>${escape(lesson.tasks || '—')}</dd></div></dl>
  <div class="dialog-actions">${button('Đóng', '', 'close')}${manage() ? `<button class="btn primary" data-action="lesson-edit" data-key="${lessonKey(lesson)}">${icon('edit')} Sửa buổi học</button>` : ''}</div></div>`);
}

function memberDialog(member) {
  const classes = member?.classes?.split(',') || [];
  setDialog(member ? 'Sửa quyền thành viên' : 'Cấp quyền thành viên', modalForm('member', `${member
    ? `<input type="hidden" name="email" value="${escape(member.email)}"><p class="muted">${escape(member.email)}</p>`
    : field('Email tài khoản Google', 'email', '', { type: 'email', length: 254, required: true })}
    ${field('Tên hiển thị', 'name', member?.name, { required: true, length: 150 })}
    <label class="field"><span>Vai trò</span><span class="select-wrap"><select name="role">${Object.entries(roles).reverse().map(([key, label]) => `<option value="${key}" ${member?.role === key ? 'selected' : ''}>${label}</option>`).join('')}</select></span></label>
    <label class="member-permission" ${member?.role === 'staff' ? '' : 'hidden'}><input type="checkbox" name="admin_access" ${member?.admin_access ? 'checked' : ''}>Cấp thêm quyền quản trị cho tài khoản này</label>
    <label class="member-permission"><input type="checkbox" name="enabled" ${member?.enabled === 0 ? '' : 'checked'}>Cho phép tài khoản đăng nhập</label>
    <fieldset><legend>Lớp phụ trách</legend><div class="checkbox-grid">${state.overview.classes.map((cls) => `<label><input type="checkbox" name="classes" value="${cls.id}" ${classes.includes(cls.id) ? 'checked' : ''}>${escape(cls.name)}</label>`).join('')}</div></fieldset>`, 'Lưu quyền'));
}

function importDialog() {
  setDialog('Nhập lịch giáo lý từ Excel', modalForm('import', `<p>Dùng mẫu Excel để nhập chương trình cả năm. Buổi đã có cùng lớp, ngày và số buổi sẽ được cập nhật.</p>
    <a class="text-link download-link" href="/api/lessons/template" download>${icon('download')} Tải mẫu Excel</a>
    <label class="field"><span>Chọn tệp .xlsx</span><input name="workbook" type="file" accept=".xlsx" required></label><small class="muted">Tối đa 2 MB và 2.000 dòng mỗi tệp.</small>`, 'Nhập lịch'));
}

function feastDialog() {
  setDialog('Cập nhật tên lễ', modalForm('feast', `${field('Ngày Chúa nhật', 'date', sunday(), { type: 'date', required: true })}
    ${field('Tên lễ', 'title', state.overview.feasts[sunday()] || '', { required: true })}`, 'Lưu tên lễ'));
}

async function noticesDialog() {
  state.overview.notices = await api('notices');
  const notices = state.overview.notices;
  setDialog('Thông báo', `<div class="notice-list">${notices.length ? notices.map(({ message, created, seen }) => `<article class="notice-entry ${seen ? '' : 'unread'}">${tile('bell')}<div><p>${escape(message)}</p><small>${dateLabel(created.slice(0, 10))}</small></div></article>`).join('') : empty('Bạn chưa có thông báo.', 'bell')}</div>`);
  if (notices.some(({ seen }) => !seen)) {
    await api('notices/read', { method: 'POST' });
    state.overview.notices.forEach((item) => { item.seen = 1; });
  }
  refreshNoticesIndicator();
}

function accountDialog() {
  const { user, demo, demoRoles } = state.session;
  const fields = demo ? `<label class="field"><span>Vai trò dùng thử</span><span class="select-wrap"><select name="role">${demoRoles.map((key) => `<option value="${key}" ${key === user.role ? 'selected' : ''}>${roles[key]}</option>`).join('')}</select></span></label>` : '';
  const classNames = ownClasses().map((id) => classById(id)?.name).filter(Boolean);
  const summary = `<div class="account-summary">${personAvatar(user.name)}<div><strong>${escape(user.name)}</strong><p>${escape(user.email)}</p></div></div>
    <p>${roleLabel(user)}${classNames.length ? ` · ${escape(classNames.join(', '))}` : ''}</p>`;
  setDialog('Tài khoản', demo ? modalForm('demo', summary + fields, 'Đổi vai trò') : `<div class="modal-form">${summary}<div class="dialog-actions">${button('Đăng xuất', 'logout', 'logout', 'primary')}</div></div>`);
}

async function submit(form) {
  const type = form.dataset.form;
  const fields = new FormData(form);
  const values = Object.fromEntries(fields);
  const options = (method, json = values) => ({ method, json });
  let message;
  if (type === 'academic-login') {
    await api('academic-demo/login', options('POST'));
    location.replace('/?demo=academic#giao-ly');
    return;
  } else if (type === 'student') {
    const result = await api('students', options('POST'));
    message = result.notified ? `Đã thêm học sinh và thông báo cho ${result.notified} huynh trưởng.` : 'Đã thêm học sinh. Lớp chưa có huynh trưởng được phân công.';
  } else if (type === 'lesson') {
    values.number = Number(values.number);
    if (values.previous) {
      const [class_id, date, number] = values.previous.split('/');
      values.previous = { class_id, date, number: Number(number) };
    }
    await api('lessons', options('PUT'));
    state.scheduleDate = sunday(values.date);
    state.scheduleYear = schoolYear(values.date);
    message = 'Đã lưu buổi học.';
  } else if (type === 'import') {
    if (!values.workbook.name.toLowerCase().endsWith('.xlsx')) throw new Error('Hãy chọn tệp .xlsx.');
    if (values.workbook.size > 2 * 1024 * 1024) throw new Error('Tệp Excel vượt quá 2 MB.');
    const result = await api('lessons/import', { method: 'POST', file: values.workbook });
    message = `Đã nhập ${result.count} buổi học vào lịch giáo lý.`;
  } else if (type === 'feast') {
    await api('feasts', options('PUT'));
    message = 'Đã cập nhật tên lễ.';
  } else if (type === 'member') {
    values.classes = fields.getAll('classes');
    values.admin_access = fields.has('admin_access');
    values.enabled = fields.has('enabled');
    await api('members', options('PUT'));
    if (values.email.toLowerCase() === state.session.user.email) state.session = await api('session');
    message = 'Đã lưu quyền thành viên.';
  } else if (type === 'demo') {
    if (!leaveChanges()) return;
    await api('demo-role', options('POST'));
    state.session = await api('session');
    state.rowsKey = '';
    state.route = [];
    state.classFilter = '';
    state.scheduleClass = '';
    history.replaceState(null, '', '#tong-quan');
    message = 'Đã đổi vai trò dùng thử.';
  }
  dialog.close();
  await loadOverview();
  if (type === 'student' && isClassDetail()) await loadRows();
  else render();
  if (message) tell(message);
}

document.addEventListener('submit', async (event) => {
  const form = event.target.closest('[data-form]');
  if (!form) return;
  event.preventDefault();
  const submitButton = form.querySelector('[type="submit"]');
  const errorBox = form.querySelector('.form-error');
  submitButton.disabled = true;
  errorBox.hidden = true;
  try { await submit(form); }
  catch (error) { errorBox.textContent = error.message; errorBox.hidden = false; }
  finally { submitButton.disabled = false; }
});

document.addEventListener('click', async (event) => {
  const trigger = event.target.closest('[data-action]');
  if (!trigger) return;
  const { action, key, status } = trigger.dataset;
  try {
    if (action === 'class-preview') {
      trigger.disabled = true;
      try {
        await api('class-preview', { method: 'POST' });
        if (state.session.staticDemo) {
          state.session = await api('session');
          await loadOverview();
          history.replaceState(null, '', '#hoc-sinh');
          await readRoute(false);
        } else location.replace('/?xem-thu=thieu-3#hoc-sinh');
      } finally { trigger.disabled = false; }
    } else if (action === 'menu') {
      state.sidebar = !state.sidebar;
      app.querySelector('.sidebar').classList.toggle('expanded', state.sidebar);
      app.querySelector('.mobile-scrim').classList.toggle('visible', state.sidebar);
      app.querySelector('.mobile-menu').setAttribute('aria-expanded', state.sidebar);
    } else if (action === 'close') dialog.close();
    else if (action === 'student') studentDialog(key);
    else if (action === 'account') accountDialog();
    else if (action === 'notices') await noticesDialog();
    else if (action === 'lesson-new') lessonDialog();
    else if (action === 'lesson-edit' || action === 'lesson-view') {
      const lesson = state.overview.lessons.find((entry) => lessonKey(entry) === key);
      if (lesson) (action === 'lesson-edit' ? lessonDialog : viewLesson)(lesson);
    } else if (action === 'import') importDialog();
    else if (action === 'feast') feastDialog();
    else if (action === 'member-new') memberDialog();
    else if (action === 'member-edit') memberDialog(state.members[Number(key)]);
    else if (action === 'save-class') await saveClass(trigger);
    else if (action === 'logout' && leaveChanges()) {
      await api('logout', { method: 'POST' });
      if (state.session.staticDemo) {
        state.session = await api('session');
        history.replaceState(null, '', '#');
        render();
      } else location.assign('/');
    } else if (action === 'status') {
      editRow(trigger, (row, rowEl, original) => {
        row.status = row.status === status ? null : status;
        row.reason = row.status === 'absent' ? original.reason || '' : '';
        for (const choice of rowEl.querySelectorAll('[data-status]')) {
          const active = choice.dataset.status === row.status;
          choice.classList.toggle('active', active);
          choice.setAttribute('aria-pressed', active);
        }
        rowEl.querySelector('.reason-cell').innerHTML = reasonInput(row);
        if (row.status === 'absent') rowEl.querySelector('.reason-input').focus();
      });
    } else if (['schedule-week', 'schedule-year'].includes(action)) {
      state.scheduleMode = action.split('-')[1];
      render();
    } else if (/^(schedule|attendance)-(back|next)$/.test(action)) {
      const [type, direction] = action.split('-');
      await changeDate(type, dateKey(type === 'schedule' ? state.scheduleDate : state.date, direction === 'back' ? -7 : 7));
    }
  } catch (error) { tell(error.message, true); }
});

document.addEventListener('input', (event) => {
  const input = event.target;
  if (input.id === 'student-search') {
    state.search = input.value;
    app.querySelector('#student-results').innerHTML = studentResults();
  } else if (input.classList.contains('score-input')) editRow(input, (row) => { row.scores[Number(input.dataset.exam)] = input.value; });
  else if (input.classList.contains('reason-input')) editRow(input, (row) => { row.reason = input.value; });
});

document.addEventListener('change', async (event) => {
  const input = event.target;
  try {
    if (input.id === 'student-class') {
      state.classFilter = input.value;
      app.querySelector('#student-results').innerHTML = studentResults();
    } else if (input.id === 'schedule-class') { state.scheduleClass = input.value; render(); }
    else if (input.id === 'schedule-year') { state.scheduleYear = input.value; render(); }
    else if (input.id === 'schedule-date' || input.id === 'attendance-date') await changeDate(input.id.split('-')[0], input.value);
    else if (input.name === 'role' && input.closest('[data-form="member"]')) {
      dialog.querySelector('.member-permission').hidden = input.value !== 'staff';
    } else if (input.name === 'class_id' && input.closest('[data-form="lesson"]') && !dialog.querySelector('[name="previous"]')) {
      const teacher = dialog.querySelector('[name="teacher"]');
      if (teacher.value === teacher.dataset.suggested) {
        const names = classById(input.value)?.teachers || '';
        teacher.value = names;
        teacher.dataset.suggested = names;
      }
    }
    else if (input.name === 'date' && input.closest('[data-form="feast"]')) dialog.querySelector('[name="title"]').value = state.overview.feasts[input.value] || '';
  } catch (error) { tell(error.message, true); }
});

window.addEventListener('hashchange', () => readRoute().catch((error) => tell(error.message, true)));
window.addEventListener('beforeunload', (event) => {
  if (!state.changes.size) return;
  event.preventDefault();
  event.returnValue = '';
});

try {
  state.session = await api('session');
  if (state.session.user) await loadOverview();
  await readRoute(false);
  if (state.session.user) setInterval(async () => {
    if (document.hidden || dialog.open) return;
    try {
      state.overview.notices = await api('notices');
      refreshNoticesIndicator();
    } catch { /* Retry on the next refresh. */ }
  }, 45000);
} catch (error) {
  app.innerHTML = `<div class="loading">${escape(error.message)} <a href="/">Tải lại</a></div>`;
}
