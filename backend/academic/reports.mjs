import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { AcademicError } from './service.mjs';

const promotion = { pass: 'Đủ điều kiện', fail: 'Chưa đạt', pending: 'Chờ dữ liệu', unconfigured: 'Chưa cấu hình' };
const attendance = { present: 'Có mặt', late: 'Đi trễ', absent: 'Vắng' };

export async function excelReport(report) {
  const book = new ExcelJS.Workbook();
  const section = (name, headers, widths) => {
    const sheet = book.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
    sheet.columns = headers.map((header, i) => ({ header, width: widths[i] || 17 }));
    sheet.getRow(1).font = { bold: true };
    return sheet;
  };
  const overview = section('Tổng hợp', ['Năm giáo lý','Ngành','Lớp','Mã thiếu nhi','Họ tên','Đã diễn ra','Đã điểm danh','Có mặt','Đi trễ','Vắng','Chuyên cần (%)','Điểm (trên 10)','Xét lên lớp','Phiên bản'], [20,19,19,13,34]);
  const marks = section('Kiểm tra', ['Năm giáo lý','Ngành','Lớp','Mã thiếu nhi','Họ tên','Cột điểm','Điểm','Thang điểm'], [20,19,19,13,34,27]);
  const visits = section('Điểm danh', ['Năm giáo lý','Ngành','Lớp','Mã thiếu nhi','Họ tên','Ngày','Buổi','Trạng thái','Lý do'], [20,19,19,13,34,15,11,15,38]);
  for (const { cls, roster, assessments, revision } of report.classes) for (const row of roster) {
    const prefix = [report.year.name, cls.sector, cls.name, row.person_id, row.display_name];
    overview.addRow([...prefix, row.held, row.marked, row.present, row.late, row.absent, row.attendanceRate, row.grade, promotion[row.promotion], revision]);
    assessments.forEach((item, i) => marks.addRow([...prefix, item.title, row.markValues[i], item.max_points / 100]));
    for (const entry of row.attendance) visits.addRow([...prefix, entry.held_on, entry.slot, attendance[entry.status], entry.reason]);
  }
  return Buffer.from(await book.xlsx.writeBuffer());
}

export function pdfReport(report, individual = false) {
  const font = [process.env.PDF_FONT_PATH, join(process.env.WINDIR || 'C:/Windows','Fonts','arial.ttf'),
    '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', '/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf', '/System/Library/Fonts/Supplemental/Arial.ttf']
    .find((path) => path && existsSync(path));
  if (!font) throw new AcademicError('Cần cấu hình PDF_FONT_PATH trỏ đến phông chữ có tiếng Việt.', 503);
  const pdf = new PDFDocument({ size: 'A4', margin: 42, info: { Title: 'Báo cáo giáo lý' } });
  const chunks = [];
  const complete = new Promise((resolve, reject) => {
    pdf.on('data', (buffer) => chunks.push(buffer));
    pdf.on('error', reject);
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
  });
  pdf.font(font).fontSize(19).text('Báo cáo giáo lý');
  pdf.fontSize(12).text(`Năm giáo lý ${report.year.name}`).moveDown();
  for (const { cls, roster, assessments, revision } of report.classes) {
    if (pdf.y > 710) pdf.addPage();
    pdf.fontSize(13).text(`${cls.sector} – ${cls.name}`);
    pdf.fontSize(9).text(`Chính sách ${revision ?? 'chưa cấu hình'} · ${roster.length} ghi danh`).moveDown(0.5);
    for (const row of roster) {
      if (pdf.y > 740) pdf.addPage();
      pdf.fontSize(10).text(`${row.display_name} (#${row.person_id}) · ${promotion[row.promotion]}`);
      pdf.fontSize(9).text(`Điểm ${row.grade ?? '—'} | Có mặt ${row.present}, trễ ${row.late}, vắng ${row.absent} | Ghi nhận ${row.marked}/${row.held} buổi`);
      if (individual) {
        for (const [index, item] of assessments.entries()) pdf.text(`${item.title} · ${row.markValues[index] ?? '—'} / ${item.max_points / 100}`);
        for (const entry of row.attendance) pdf.text(`${entry.held_on} · Buổi ${entry.slot} · ${attendance[entry.status]}${entry.reason ? ` · ${entry.reason}` : ''}`);
      }
      pdf.moveDown(0.4);
    }
    pdf.moveDown(0.6);
  }
  pdf.end();
  return complete;
}
