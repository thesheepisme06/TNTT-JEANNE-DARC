import { api } from './api.mjs';
import { today } from './calendar.mjs';

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char]));
const request = (path = '', method, json) => api(`academic${path}`, { method, json });
const select = (name, items, selected) => `<select name="${name}">${items.map(([value, label]) => `<option value="${esc(value)}" ${String(value) === String(selected) ? 'selected' : ''}>${esc(label)}</option>`).join('')}</select>`;
const field = (label, control) => `<label class="field"><span>${label}</span>${control}</label>`;
const input = (name, value = '', type = 'text', limits = '') => `<input name="${name}" type="${type}" value="${esc(value)}" ${limits}>`;
const form = (name, content, label) => `<form class="study-form" data-study-form="${name}">${content}<button type="submit" class="btn ${name.endsWith('-save') ? 'primary' : 'secondary'}">${label}</button></form>`;
const section = (title, content) => `<details class="panel study-section"><summary>${title}</summary>${content}</details>`;
const submitButtons = (query) => ['xlsx','pdf'].map((format) => `<a class="btn secondary" href="/api/academic/report?${new URLSearchParams({ ...query, format })}">${format === 'xlsx' ? 'Tải Excel' : 'Tải PDF'}</a>`).join(' ');
const statusNames = [['','Chưa ghi'],['present','Có mặt'],['late','Đi trễ'],['absent','Vắng']];
const decision = { pass: 'Đủ điều kiện', fail: 'Chưa đạt', pending: 'Chờ dữ liệu', unconfigured: 'Chưa cấu hình' };
const preference = {};

export async function mountAcademic(root) {
  const state = { year: preference.year, classId: preference.classId, tab: preference.tab || 'roster', people: [], person: null, sessionId: null, report: null, audit: null };
  let catalog, detail, busy = false;
  async function reload() {
    catalog = await request(state.year ? `?year=${state.year}` : '');
    state.year = catalog.selected?.id;
    state.classId = catalog.classes.find(({ id }) => id === state.classId)?.id || catalog.classes[0]?.id;
    detail = state.classId ? await request(`/classes/${state.classId}`) : null;
    state.report = null;
    if (!detail?.permissions.teach && ['marks','policy','report'].includes(state.tab)) state.tab = 'roster';
    if (detail && !detail.sessions.some(({ id }) => id === state.sessionId)) {
      state.sessionId = detail.sessions.findLast(({ state }) => state === 'held')?.id ||
        detail.sessions.find(({ held_on, state }) => held_on >= today() && state !== 'cancelled')?.id || detail.sessions[0]?.id;
    }
    if (state.tab === 'report' && detail?.permissions.teach) state.report = await request(`/report?year=${state.year}&class=${state.classId}`);
    Object.assign(preference, { year: state.year, classId: state.classId, tab: state.tab });
    draw();
  }

  function draw(message = '') {
    const options = [['roster','Thiếu nhi'],['attendance','Buổi và điểm danh'],['marks','Điểm kiểm tra'],['policy','Xét lên lớp'],['report','Báo cáo']];
    root.innerHTML = `<div class="page-heading"><div><h1>Hồ sơ giáo lý</h1><p>Quản lý dữ liệu theo năm và lớp.</p></div></div>
      <p id="study-message" role="status">${esc(message)}</p>
      <div class="panel study-section study-row">${field('Năm giáo lý', select('study-year', catalog.years.map((y) => [y.id, `${y.name}${y.closed ? ' (đã khóa)' : ''}`]), state.year))}
      ${field('Lớp', select('study-class', catalog.classes.map((c) => [c.id, `${c.name} · ${c.sector}`]), state.classId))}<button type="button" class="btn secondary" data-study="refresh">Tải lại</button></div>
      ${catalog.admin ? catalogEditor() : ''}
      ${detail ? `<div class="tabs study-row">${options.filter(([key]) => ['roster','attendance'].includes(key) || detail.permissions.teach).map(([key, label]) =>
        `<button type="button" class="btn ${state.tab === key ? 'primary' : 'secondary'}" data-study="tab" data-key="${key}">${label}</button>`).join('')}</div>
        ${detail.cls.closed ? '<p class="muted">Năm đã khóa. Có thể xem lịch sử và tải báo cáo.</p>' : ''}
        ${(views[state.tab] || rosterView)()}` : '<p>Chưa có lớp được phân công trong năm này.</p>'}
      ${state.person ? personView() : ''}`;
  }

  function catalogEditor() {
    const year = catalog.selected;
    const audit = state.audit ? `<ul>${state.audit.map((row) => `<li>${esc(row.occurred_at)} UTC · ${esc(row.action)} · ${esc(row.actor)} · ${esc(row.target)}</li>`).join('')}</ul>` : '';
    return section('Cấu hình năm, ngành và lớp',
      form('years', field('Tên năm', input('name','','text','required')) + field('Từ', input('starts_on','','date','required')) + field('Đến', input('ends_on','','date','required')), 'Tạo năm') +
      form('sectors', field('Mã ngành', input('code','','text','required')) + field('Tên ngành', input('name','','text','required')), 'Tạo ngành') +
      (year && !year.closed ? form('classes', field('Tên lớp', input('name','','text','required')) + field('Ngành', select('sector_code', catalog.sectors.map((s) => [s.code, s.name]))), 'Tạo lớp trong năm') +
      (detail ? form('class-settings',field('Tên lớp đang chọn',input('name',detail.cls.name,'text','required')) +
        field('Ngành',select('sector_code',catalog.sectors.map((s)=>[s.code,s.name]),detail.cls.sector_code)), 'Sửa lớp đang chọn') : '') +
      `<button type="button" class="btn secondary" data-study="close-year">Khóa năm ${esc(year.name)}</button>` : '') +
      `<button type="button" class="btn secondary" data-study="audit">Xem nhật ký</button>${audit}`);
  }

  function rosterView() {
    const { cls, permissions, roster, teachers, directory } = detail;
    const editor = permissions.office && !cls.closed ? section('Ghi danh hoặc chuyển lớp',
      form('person-search', field('Tìm hồ sơ để lấy mã', input('q')), 'Tìm') +
      (state.people.length ? `<ul>${state.people.map((p) => `<li>#${p.id} · ${esc(p.name)}</li>`).join('')}</ul>` : '') +
      form('enroll', field('Tên nếu tạo hồ sơ mới', input('name')) + field('Mã hồ sơ có sẵn', input('person_id','','number','min="1"')) +
        field('Ngày vào lớp', input('joined_on', cls.starts_on, 'date','required')) + '<label><input name="transfer" type="checkbox"> Chuyển từ lớp khác trong năm</label>', 'Ghi danh')) : '';
    return `${editor}${directory?.length ? `<section class="panel study-section"><h2>Huynh trưởng theo sổ</h2><p>${directory.map(esc).join(', ')}</p></section>` : ''}${section('Phân công quyền giáo lý viên',
      `<p>${teachers.map((u) => esc(u.name)).join(', ') || 'Chưa phân công'}</p>` + (permissions.admin && !cls.closed ?
        form('teachers', field('Email tài khoản', input('email','','email','required')) + field('Thao tác', select('enabled', [['true','Thêm'],['false','Gỡ']])), 'Lưu phân công') : ''))}
      <div class="panel table-scroll"><table class="data-table"><thead><tr><th>Mã</th><th>Thiếu nhi</th><th>Vào lớp</th><th>Rời lớp</th><th></th></tr></thead><tbody>
      ${roster.map((e) => `<tr><td>#${e.person_id}</td><td>${esc(e.display_name)}</td><td>${e.joined_on}</td><td>${e.ended_on || '—'}</td>
        <td><button type="button" class="text-link" data-study="person" data-key="${e.person_id}">Lịch sử</button></td></tr>`).join('')}</tbody></table></div>`;
  }

  function personView() {
    const { person, history } = state.person;
    return `<section class="panel study-section"><h2>Lịch sử · ${esc(person.name)}</h2><ul>${history.map((entry) =>
      `<li>${esc(entry.year_name)} · ${esc(entry.class_name)} · ${esc(entry.display_name)} · ${entry.joined_on}${entry.ended_on ? ` đến ${entry.ended_on}` : ''}</li>`).join('')}</ul>
      ${catalog.office ? form('person-name', field('Sửa tên hồ sơ', input('name', person.name, 'text', 'required')), 'Lưu tên') : ''}
      ${detail?.permissions.teach ? submitButtons({ year: state.year, person: person.id }) : ''} <button type="button" class="btn secondary" data-study="hide-person">Đóng hồ sơ</button></section>`;
  }

  function attendanceView() {
    const { cls, sessions, permissions, roster, attendance } = detail;
    const selected = sessions.find((s) => s.id === state.sessionId);
    const editable = permissions.teach && !cls.closed && selected?.state === 'held';
    const fields = (existing) => field('Ngày', input('held_on',existing?.held_on || cls.starts_on,'date','required')) +
      field('Buổi số trong ngày', input('slot',existing?.slot || 1,'number','min="1" max="20" required')) + field('Tên buổi', input('title',existing?.title,'text','required')) +
      field('Ghi chú', `<textarea name="notes" rows="2" maxlength="5000">${esc(existing?.notes)}</textarea>`) +
      field('Trạng thái', select('state', [['planned','Dự kiến'],['held','Đã diễn ra'],['cancelled','Đã hủy']], existing?.state));
    const rows = selected && permissions.teach ? roster.filter((e) => e.joined_on <= selected.held_on && (!e.ended_on || e.ended_on > selected.held_on)).map((entry) => {
      const record = attendance.find((a) => a.session_id === selected.id && a.enrollment_id === entry.id);
      return `<tr data-enrollment="${entry.id}" data-version="${record?.version || 0}"><td>${esc(entry.display_name)}</td><td>${editable ? select('status', statusNames, record?.status || '') : statusNames.find(([key]) => key === (record?.status || ''))[1]}</td><td>${editable ? input('reason', record?.reason || '', 'text', 'maxlength="500" aria-label="Lý do vắng"') : esc(record?.reason)}</td></tr>`;
    }).join('') : '';
    return `<div class="study-row">${field('Chọn buổi', select('study-session', sessions.map((s) => [s.id, `${s.held_on} · ${s.slot} · ${s.title} · ${({planned:'Dự kiến',held:'Đã diễn ra',cancelled:'Đã hủy'})[s.state]}`]), state.sessionId))}</div>
      ${selected ? `<div class="panel study-section"><strong>${esc(selected.title)}</strong>${selected.notes ? `<p>${esc(selected.notes)}</p>` : ''}
      ${detail.directory?.length ? `<p class="muted">Huynh trưởng phụ trách lớp · ${detail.directory.map(esc).join(', ')}</p>` : ''}</div>` : ''}
      ${permissions.office && !cls.closed ? section('Thêm hoặc sửa buổi', form('session-new', fields(), 'Thêm buổi') + (selected ? form('session-edit', fields(selected), 'Lưu buổi đang chọn') : '')) : ''}
      ${rows ? `<form data-study-form="attendance-save"><div class="panel table-scroll"><table class="data-table"><thead><tr><th>Thiếu nhi</th><th>Trạng thái</th><th>Lý do vắng</th></tr></thead><tbody>${rows}</tbody></table></div>
      ${editable ? '<button type="submit" class="btn primary">Lưu điểm danh</button>' : ''}</form>` : '<p>Chọn buổi có học sinh trong phạm vi quyền của bạn.</p>'}`;
  }

  function marksView() {
    const { assessments, roster, marks, cls, permissions } = detail;
    const fields = (column) => field('Tên cột', input('title',column?.title,'text','required')) +
      field('Thứ tự', input('position',column?.position || Math.max(0,...assessments.map((a) => a.position)) + 1,'number','min="1" max="40" required')) +
      field('Thang điểm', input('maximum',column ? column.max_points / 100 : 10,'number','min="0.01" max="100" step="0.01" required'));
    const columns = assessments.map((a) => `<th>${esc(a.title)} / ${a.max_points / 100}</th>`).join('');
    const rows = roster.map((entry) => `<tr><td>${esc(entry.display_name)}</td>${assessments.map((assessment) => {
      const record = marks.find((m) => m.assessment_id === assessment.id && m.enrollment_id === entry.id);
      const value = record?.points == null ? '' : record.points / 100;
      return `<td>${cls.closed ? (value === '' ? '—' : value) : `<input class="study-score" aria-label="${esc(`${assessment.title} · ${entry.display_name}`)}" inputmode="decimal" data-enrollment="${entry.id}" data-assessment="${assessment.id}" data-version="${record?.version || 0}" value="${value}">`}</td>`;
    }).join('')}</tr>`).join('');
    return `${permissions.admin && !cls.closed ? section('Quản lý cột điểm', form('assessment-new', fields(), 'Thêm cột') + assessments.map((c) =>
      form(`assessment-${c.id}`, fields(c), `Lưu cột ${c.position}`)).join('')) : ''}
      <form data-study-form="marks-save"><div class="panel table-scroll"><table class="data-table"><thead><tr><th>Thiếu nhi</th>${columns}</tr></thead><tbody>${rows}</tbody></table></div>
      ${!cls.closed && assessments.length && roster.length ? '<button type="submit" class="btn primary">Lưu điểm</button>' : ''}</form>`;
  }

  function policyView() {
    const { policy, assessments, permissions, cls } = detail;
    const def = policy?.definition;
    if (!permissions.admin || cls.closed) return `<p>${policy ? `Phiên bản công thức ${policy.revision}. Xem kết quả ở Báo cáo.` : 'Lớp chưa có công thức.'}</p>`;
    return `<h2>Công thức ${policy ? `· Phiên bản ${policy.revision}` : ''}</h2>
      ${form('policy', field('Cách tính', select('method', [['weighted','Trung bình có trọng số'],['minimum','Lấy thấp nhất'],['maximum','Lấy cao nhất']],def?.method)) +
        field('Khi thiếu điểm', select('missing', [['pending','Chờ đủ điểm'],['ignore','Bỏ qua cột thiếu'],['zero','Tính điểm thiếu là 0']],def?.missing)) +
        field('Mẫu số chuyên cần', select('attendanceBase', [['held','Buổi đã diễn ra'],['marked','Buổi đã ghi nhận']],def?.attendanceBase)) +
        field('Số chữ số làm tròn', input('decimals', def?.decimals ?? 2,'number','min="0" max="4" required')) +
        `<fieldset><legend>Cột và trọng số</legend>${assessments.map((item) => { const match = def?.components.find((c) => c.assessment === item.id);return `<label class="study-row"><input type="checkbox" name="component" value="${item.id}" ${match ? 'checked' : ''}> ${esc(item.title)} ${input(`weight_${item.id}`,match?.weight ?? 1,'number','step="any" min="0.001" aria-label="Trọng số"')}</label>`; }).join('')}</fieldset>` +
        field('Điều kiện lên lớp (JSON)', `<textarea name="promotion" rows="8" required placeholder='{"metric":"grade","op":"gte","value":5}'>${def ? esc(JSON.stringify(def.promotion, null, 2)) : ''}</textarea>`) +
        '<p class="muted">Dùng grade (điểm /10), attendance (% chuyên cần), absences (số buổi vắng), mark (điểm cột /10, thêm assessment). Toán tử gte, gt, lte, lt, eq. Nhóm điều kiện dùng logic all hoặc any và mảng rules.</p>', 'Lưu phiên bản công thức')}`;
  }

  function reportView() {
    const cls = detail.cls;
    const rows = state.report?.classes[0]?.roster || [];
    return `<div class="panel study-section"><h2>Báo cáo</h2><ul>
      <li>Lớp ${esc(cls.name)} ${submitButtons({ year: cls.year_id, class: cls.id })}</li><li>Ngành ${esc(cls.sector)} ${submitButtons({ year: cls.year_id, sector: cls.sector_code })}</li>
      <li>Năm ${esc(cls.year_name)} ${submitButtons({ year: cls.year_id })}</li></ul></div>
      <div class="panel table-scroll"><table class="data-table"><thead><tr><th>Thiếu nhi</th><th>Có mặt</th><th>Đi trễ</th><th>Vắng</th><th>Đã ghi/buổi</th><th>Chuyên cần</th><th>Điểm /10</th><th>Kết quả</th><th>Tải cá nhân</th></tr></thead><tbody>
      ${rows.map((row) => `<tr><td>${esc(row.display_name)}</td><td>${row.present}</td><td>${row.late}</td><td>${row.absent}</td><td>${row.marked}/${row.held}</td><td>${row.attendanceRate == null ? '—' : `${row.attendanceRate}%`}</td><td>${row.grade ?? '—'}</td><td>${decision[row.promotion]}</td><td>${submitButtons({ year: cls.year_id, person: row.person_id })}</td></tr>`).join('')}</tbody></table></div>`;
  }

  const views = { roster: rosterView, attendance: attendanceView, marks: marksView, policy: policyView, report: reportView };
  // The first load draws after the view functions have been registered.
  root.addEventListener('change', (event) => act(async () => {
    const { name, value } = event.target;
    if (name === 'study-year') { state.year = Number(value); state.classId = null; state.person = null; state.audit = null; await reload(); }
    if (name === 'study-class') { state.classId = Number(value); state.person = null; await reload(); }
    if (name === 'study-session') { state.sessionId = Number(value); draw(); }
  }));
  root.addEventListener('click', (event) => {
    const button = event.target.closest('[data-study]');
    if (!button) return;
    act(async () => {
      const { study, key } = button.dataset;
      if (study === 'tab') { state.tab = key; state.person = null; await reload(); }
      if (study === 'refresh') await reload();
      if (study === 'audit') { state.audit = await request(`/audit${state.year ? `?year=${state.year}` : ''}`); draw(); root.querySelector('details').open = true; }
      if (study === 'person') { state.person = await request(`/people/${key}`); draw(); root.querySelector('h2:last-of-type')?.scrollIntoView({ block: 'nearest' }); }
      if (study === 'hide-person') { state.person = null; draw(); }
      if (study === 'close-year' && confirm('Khóa năm giáo lý này và ngừng ghi thay đổi?')) { await request(`/years/${state.year}/close`, 'POST'); await reload(); }
    });
  });
  root.addEventListener('submit', (event) => {
    const form = event.target;
    if (!form.dataset.studyForm) return;
    event.preventDefault();
    act(async () => {
      const key = form.dataset.studyForm;
      const data = new FormData(form), values = Object.fromEntries(data);
      const base = `/classes/${state.classId}`;
      if (['years','sectors','classes'].includes(key)) {
        const result = await request(`/${key}`,'POST',{ ...values, year_id: state.year });
        if (key === 'years') state.year = result.id;
        if (key === 'classes') state.classId = result.id;
      } else if (key === 'person-search') {
        state.people = await request(`/people?q=${encodeURIComponent(values.q)}`);
        draw(); root.querySelector('[data-study-form="person-search"]').closest('details').open = true; return;
      } else if (key === 'person-name') {
        await request(`/people/${state.person.person.id}`, 'PUT', { name: values.name, version: state.person.person.version });
        state.person = await request(`/people/${state.person.person.id}`);
      } else if (key === 'enroll') {
        await request(`${base}/enroll`,'POST',{ ...values, person_id: values.person_id ? Number(values.person_id) : null, transfer: data.has('transfer') });
      } else if (key === 'class-settings') {
        await request(`${base}/settings`,'POST',{ ...values, version: detail.cls.version });
      } else if (key === 'teachers') {
        await request(`${base}/teachers`,'POST',{ email: values.email, enabled: values.enabled === 'true' });
      } else if (key.startsWith('session-')) {
        const existing = key === 'session-edit' ? detail.sessions.find(({ id }) => id === state.sessionId) : null;
        const result = await request(`${base}/sessions`,'POST',{ ...values, slot: Number(values.slot), id: existing?.id, version: existing?.version });
        state.sessionId = result.id;
      } else if (key.startsWith('assessment-')) {
        const existing = detail.assessments.find(({ id }) => key === `assessment-${id}`);
        await request(`${base}/assessments`,'POST',{ ...values, position: Number(values.position), maximum: Number(values.maximum), id: existing?.id, version: existing?.version });
      } else if (key === 'policy') {
        const promotion = JSON.parse(values.promotion);
        const components = data.getAll('component').map((id) => ({ assessment: Number(id), weight: Number(values[`weight_${id}`]) }));
        await request(`${base}/policy`,'POST',{ version: detail.policy?.revision || 0,
          definition: { method: values.method, missing: values.missing, attendanceBase: values.attendanceBase, decimals: Number(values.decimals), components, promotion } });
      } else if (key === 'attendance-save') {
        const entries = [...form.querySelectorAll('[data-enrollment]')].flatMap((row) => {
          const enrollment_id = Number(row.dataset.enrollment);
          const original = detail.attendance.find((a) => a.session_id === state.sessionId && a.enrollment_id === enrollment_id);
          const status = row.querySelector('select').value || null, reason = status === 'absent' ? row.querySelector('input').value.trim() : '';
          return (status === (original?.status ?? null) && reason === (original?.reason ?? '')) ? [] : [{ session_id: state.sessionId, enrollment_id, status, reason, version: Number(row.dataset.version) }];
        });
        if (entries.length) await request(`${base}/attendance`, 'PUT', { entries });
      } else if (key === 'marks-save') {
        const entries = [...form.querySelectorAll('.study-score')].flatMap((cell) => {
          const enrollment_id = Number(cell.dataset.enrollment), assessment_id = Number(cell.dataset.assessment);
          const old = detail.marks.find((mark) => mark.enrollment_id === enrollment_id && mark.assessment_id === assessment_id);
          const value = cell.value.trim().replace(',', '.');
          if (value && !/^\d{1,3}(?:\.\d{1,2})?$/.test(value)) throw new Error('Nhập điểm với tối đa hai chữ số thập phân.');
          const points = value ? Number(value) : null;
          return points === (old?.points == null ? null : old.points / 100) ? [] : [{ enrollment_id, assessment_id, points, version: Number(cell.dataset.version) }];
        });
        if (entries.length) await request(`${base}/marks`, 'PUT', { entries });
      }
      await reload();
      root.querySelector('#study-message').textContent = 'Đã lưu thay đổi.';
    });
  });
  async function act(work) {
    if (busy || !root.isConnected) return;
    busy = true;
    const status = root.querySelector('#study-message');
    if (status) { status.textContent = ''; status.classList.remove('form-error'); }
    try { await work(); }
    catch (error) {
      status.textContent = error instanceof SyntaxError ? 'JSON điều kiện chưa hợp lệ.' : error.message;
      status.classList.add('form-error');
    } finally { busy = false; }
  }
  await reload();
}
