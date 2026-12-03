import { dateKey, sunday } from '../frontend/calendar.mjs';

const classId = 'thieu-3';
const demoClass = { id: classId, name: 'Thiếu 3', sector: 'Thiếu', teachers: 'Trưởng An, Trưởng Bình, Trưởng Chi' };
const demoUser = { email: 'huynhtruong@example.test', name: 'Huynh trưởng Thiếu 3', role: 'teacher', teachingClasses: [classId] };
const sampleNames = ['Nguyễn Minh An', 'Trần Gia Bảo', 'Lê Thiên Ân', 'Phạm An Nhiên', 'Võ Khánh Linh', 'Đặng Anh Minh', 'Ngô Nhật Nam', 'Bùi Phương Vy'];
const demoRoster = sampleNames.map((name, index) => ({ id: index + 1, name, class_id: classId }));
const demoDate = sunday();
const demoLessons = ['Lắng nghe Lời Chúa', 'Chia sẻ và phục vụ', 'Sống yêu thương'].map((title, index) => ({
  class_id: classId, date: dateKey(demoDate, index * 7), number: index + 1, title, time: '08:00–09:00',
  description: 'Bài giáo lý minh họa cho lớp Thiếu 3.', tasks: 'Chuẩn bị phiếu thảo luận.', teacher: demoClass.teachers, assistant: '',
}));
const demoStorageKey = 'tntt-jeanne-darc-static-demo-v1';
let demoData = {
  entered: true, attendance: {}, scores: {},
  notices: [{ id: 1, message: 'Lịch giáo lý mẫu đã được cập nhật.', created: `${demoDate}T00:00:00`, seen: 0 }],
};
try {
  const saved = localStorage.getItem(demoStorageKey);
  if (saved) demoData = JSON.parse(saved);
} catch { /* The demo still works in memory. */ }

function saveDemo() {
  try { localStorage.setItem(demoStorageKey, JSON.stringify(demoData)); }
  catch { /* The next page load will use the sample data again. */ }
}

export async function api(path, { method = 'GET', json } = {}) {
  const [route, query] = path.split('?');
  if (route === 'session') {
    return { user: demoData.entered ? demoUser : null, classPreview: true, staticDemo: true, googleEnabled: false };
  }
  if (route === 'class-preview' && method === 'POST') {
    demoData.entered = true;
    saveDemo();
    return { ok: true };
  }
  if (!demoData.entered) throw new Error('Hãy mở lớp Thiếu 3 để xem thử.');
  if (route === 'logout') {
    demoData.entered = false;
  } else if (route === 'overview') {
    const week = dateKey(demoDate, -7);
    const records = Object.values(demoData.attendance[week] || {});
    return {
      classes: [{ ...demoClass, count: demoRoster.length }], students: demoRoster, lessons: demoLessons,
      feasts: {}, leadership: [], notices: demoData.notices, week,
      counts: { marked: records.length, attended: records.filter(({ status }) => status !== 'absent').length },
    };
  } else if (route === 'notices') {
    return demoData.notices;
  } else if (route === 'notices/read') {
    for (const notice of demoData.notices) notice.seen = 1;
  } else if (route === `classes/${classId}`) {
    const date = new URLSearchParams(query).get('date');
    return demoRoster.map((student) => ({
      ...student,
      ...(demoData.attendance[date]?.[student.id] || { status: null, reason: '' }),
      scores: demoData.scores[student.id] || Array(5).fill(null),
    }));
  } else if (route === `classes/${classId}/attendance` && method === 'PUT') {
    const records = demoData.attendance[json.date] ??= {};
    for (const { id, status, reason } of json.entries) {
      if (status) records[id] = { status, reason };
      else delete records[id];
    }
  } else if (route === `classes/${classId}/scores` && method === 'PUT') {
    for (const { id, scores, exams } of json.entries) {
      const previous = demoData.scores[id] ??= Array(5).fill(null);
      for (const index of exams) previous[index] = scores[index];
    }
  } else throw new Error('Tính năng này cần bản quản lý giáo xứ.');
  saveDemo();
  return { ok: true };
}
