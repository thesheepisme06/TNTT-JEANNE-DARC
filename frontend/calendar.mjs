const parishDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function today() {
  const parts = Object.fromEntries(parishDate.formatToParts().map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function dateKey(date, offset = 0) {
  const parsed = new Date(`${date}T00:00:00Z`);
  parsed.setUTCDate(parsed.getUTCDate() + offset);
  return parsed.toISOString().slice(0, 10);
}

export function sunday(date = today()) {
  return dateKey(date, (7 - new Date(`${date}T00:00:00Z`).getUTCDay()) % 7);
}

export function dateLabel(date, options = { dateStyle: 'short' }) {
  return new Intl.DateTimeFormat('vi-VN', { ...options, timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));
}

const weekNumber = (date, start) => Math.round((Date.parse(date) - Date.parse(start)) / (7 * 86400000));
const roman = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];

function easterSunday(year) {
  // Gregorian Meeus/Jones/Butcher calculation.
  const lunarCycle = year % 19;
  const century = Math.floor(year / 100);
  const yearInCentury = year % 100;
  const leapCenturies = Math.floor(century / 4);
  const moonCorrection = Math.floor((century - Math.floor((century + 8) / 25) + 1) / 3);
  const paschalMoon = (19 * lunarCycle + century - leapCenturies - moonCorrection + 15) % 30;
  const weekdayOffset = (32 + 2 * (century % 4) + 2 * Math.floor(yearInCentury / 4) - paschalMoon - yearInCentury % 4) % 7;
  const correction = Math.floor((lunarCycle + 11 * paschalMoon + 22 * weekdayOffset) / 451);
  const dayOffset = paschalMoon + weekdayOffset - 7 * correction + 114;
  return new Date(Date.UTC(year, Math.floor(dayOffset / 31) - 1, dayOffset % 31 + 1)).toISOString().slice(0, 10);
}

export function feastLabel(date) {
  const year = date.slice(0, 4);
  const christmas = `${year}-12-25`;
  const firstAdvent = sunday(`${year}-11-27`);
  if (date === christmas) return 'Lễ Chúa Giáng Sinh';
  if (date > christmas) return 'Lễ Thánh Gia Thất';
  if (date >= firstAdvent) return `Chúa nhật ${roman[weekNumber(date, firstAdvent)]} Mùa Vọng`;

  const epiphany = sunday(`${year}-01-02`);
  const baptism = dateKey(epiphany, Number(epiphany.slice(-2)) >= 7 ? 1 : 7);
  if (date < epiphany) return date.endsWith('01-01') ? 'Lễ Đức Maria, Mẹ Thiên Chúa' : 'Chúa nhật Mùa Giáng Sinh';
  if (date === epiphany) return 'Lễ Chúa Hiển Linh';
  if (date === baptism) return 'Lễ Chúa Giêsu chịu phép rửa';

  const easter = easterSunday(Number(year));
  const firstLent = dateKey(easter, -42);
  const easterWeek = weekNumber(date, easter);
  if (easterWeek === -1) return 'Chúa nhật Lễ Lá';
  if (date >= firstLent && date < easter) return `Chúa nhật ${roman[weekNumber(date, firstLent)]} Mùa Chay`;
  if (easterWeek === 0) return 'Chúa nhật Phục Sinh';
  if (easterWeek > 0 && easterWeek < 6) return `Chúa nhật ${roman[easterWeek]} Phục Sinh`;
  if (easterWeek === 6) return 'Lễ Chúa Thăng Thiên';
  if (easterWeek === 7) return 'Lễ Chúa Thánh Thần Hiện Xuống';
  if (easterWeek === 8) return 'Lễ Chúa Ba Ngôi';
  if (easterWeek === 9) return 'Lễ Mình và Máu Thánh Chúa Kitô';

  const fixedFeasts = {
    '02-02': 'Lễ Dâng Chúa Giêsu trong Đền Thánh', '06-24': 'Lễ Sinh nhật Thánh Gioan Tẩy Giả',
    '06-29': 'Lễ Thánh Phêrô và Thánh Phaolô Tông đồ', '08-06': 'Lễ Chúa Giêsu Hiển Dung',
    '08-15': 'Lễ Đức Mẹ Hồn Xác Lên Trời', '09-14': 'Lễ Suy Tôn Thánh Giá',
    '11-01': 'Lễ Các Thánh Nam Nữ', '11-02': 'Lễ Cầu Cho Các Tín Hữu Đã Qua Đời',
    '11-09': 'Lễ Cung Hiến Thánh Đường Latêranô',
  };
  if (fixedFeasts[date.slice(5)]) return fixedFeasts[date.slice(5)];
  const christKing = dateKey(firstAdvent, -7);
  if (date === christKing) return 'Lễ Chúa Kitô Vua';
  const ordinaryWeek = date < firstLent ? 2 + weekNumber(date, sunday(dateKey(baptism, 1))) : 34 + weekNumber(date, christKing);
  return `Chúa nhật ${ordinaryWeek} Thường Niên`;
}
