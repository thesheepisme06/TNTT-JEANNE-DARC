import ExcelJS from 'exceljs';

const columns = ['Lớp', 'Buổi số', 'Giờ học', 'Ngày học', 'Bài học', 'Nội dung', 'Việc chuẩn bị', 'Huynh trưởng', 'Trợ giảng'];
export const excelType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export async function template() {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Lịch giáo lý', { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.columns = columns.map((header, index) => ({ header, width: index < 4 ? 18 : 35 }));
  sheet.getRow(1).font = { color: { argb: 'FFFFFFFF' }, bold: true };
  sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4E2C76' } };
  sheet.getColumn(3).numFmt = '@';
  sheet.getColumn(4).numFmt = 'dd/mm/yyyy';
  const notes = book.addWorksheet('Hướng dẫn');
  notes.getColumn(1).width = 100;
  notes.addRows([
    ['Nhập dữ liệu ở trang tính Lịch giáo lý và giữ nguyên dòng tiêu đề.'],
    ['Bắt buộc điền Lớp, Buổi số, Ngày học và Bài học.'],
    ['Ngày học có thể là ô ngày Excel hoặc nhập theo DD/MM/YYYY.'],
    ['Ví dụ: Ấu 1 | 12 | 08:00–09:00 | 06/12/2026 | Chúa Giêsu đến với chúng ta'],
    ['Tên lớp: Chiên Con, Ấu 1–3, Thiếu 1–3, Nghĩa 1–3, Hiệp (hoặc Hiệp 1), Hiệp 2, Dự Trưởng.'],
    ['Trùng lớp, ngày và buổi số với lịch hiện có sẽ cập nhật buổi học đó.'],
  ]);
  return book.xlsx.writeBuffer();
}

function boundedArchive(buffer) {
  const end = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0 || end + 22 > buffer.length) return false;
  const count = buffer.readUInt16LE(end + 10);
  let offset = buffer.readUInt32LE(end + 16);
  let expandedSize = 0;
  if (count > 250) return false;
  for (let entry = 0; entry < count; entry++) {
    if (offset + 46 > end || buffer.readUInt32LE(offset) !== 0x02014b50) return false;
    expandedSize += buffer.readUInt32LE(offset + 24);
    if (expandedSize > 30 * 1024 * 1024) return false;
    offset += 46 + buffer.readUInt16LE(offset + 28) + buffer.readUInt16LE(offset + 30) + buffer.readUInt16LE(offset + 32);
  }
  return offset === end;
}

export async function parseWorkbook(buffer, fail) {
  if (!boundedArchive(buffer)) fail('Tệp Excel không hợp lệ hoặc quá lớn.');
  const book = new ExcelJS.Workbook();
  try {
    await book.xlsx.load(buffer, { ignoreNodes: ['drawing', 'dataValidations', 'conditionalFormatting'] });
  } catch {
    fail('Không đọc được tệp Excel. Hãy sử dụng mẫu .xlsx.');
  }
  const sheet = book.getWorksheet('Lịch giáo lý') || book.worksheets[0];
  if (!sheet || columns.some((header, index) => sheet.getRow(1).getCell(index + 1).text.trim() !== header)) {
    fail('Tiêu đề cột không khớp mẫu. Hãy tải lại mẫu Excel từ ứng dụng.');
  }
  if (sheet.rowCount > 2001) fail('Mỗi tệp được nhập tối đa 2.000 dòng.');
  const rows = [];
  sheet.eachRow((row, index) => {
    if (index === 1) return;
    const values = columns.map((_, column) => row.getCell(column + 1).text.trim());
    if (values.every((value) => !value)) return;
    const [className, number, timeText, dateText, title, description, tasks, teacher, assistant] = values;
    const timeCell = row.getCell(3).value;
    let time = timeText;
    if (timeCell instanceof Date) time = timeCell.toISOString().slice(11, 16);
    else if (typeof timeCell === 'number' && timeCell >= 0 && timeCell < 1) {
      const minutes = Math.floor(timeCell * 1440 + 0.000001);
      time = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
    }
    const dateCell = row.getCell(4).value;
    const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(dateText);
    const date = dateCell instanceof Date ? dateCell.toISOString().slice(0, 10) : match
      ? `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}` : dateText;
    rows.push({ index, className, number: Number(number), time, date, title, description, tasks, teacher, assistant });
  });
  if (!rows.length) fail('Tệp chưa có buổi học nào.');
  return rows;
}
