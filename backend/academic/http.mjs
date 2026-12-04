import { transaction } from '../database.mjs';
import { excelType } from '../workbook.mjs';
import { writeAudit } from './repository.mjs';
import { AcademicError, auditLog, catalog, changeClass, classDetail, closeYear, createCatalog, people, personHistory, report, updatePerson } from './service.mjs';
import { excelReport, pdfReport } from './reports.mjs';

export async function academicHttp(request, response, url, user, body, json) {
  const path = url.pathname.slice('/api/academic'.length);
  const method = request.method;
  const params = Object.fromEntries(url.searchParams);
  try {
    if (!path && method === 'GET') return json(response, catalog(user, params.year));
    if (path === '/people' && method === 'GET') return json(response, people(user, params.q));
    if (path === '/audit' && method === 'GET') return json(response, auditLog(user, params.year));
    if (path === '/report' && method === 'GET') {
      const format = params.format || 'json';
      if (!['json', 'xlsx', 'pdf'].includes(format)) throw new AcademicError('Định dạng báo cáo không hợp lệ.');
      const data = transaction(() => report(user, params), { readOnly: true });
      if (format === 'json') return json(response, data);
      const file = await (format === 'xlsx' ? excelReport(data) : pdfReport(data, Boolean(params.person)));
      transaction(() => writeAudit(user.email, 'report.export', params.person || params.class || params.sector || data.year.id,
        { year_id: data.year.id, detail: { format } }));
      response.writeHead(200, { 'Content-Type': format === 'xlsx' ? excelType : 'application/pdf',
        'Content-Disposition': `attachment; filename="bao-cao-giao-ly.${format}"` });
      return response.end(file);
    }
    if (method === 'POST' && ['/years', '/sectors', '/classes'].includes(path)) {
      return json(response, createCatalog(user, path.slice(1), await body(request)), 201);
    }
    const close = /^\/years\/(\d+)\/close$/.exec(path);
    if (close && method === 'POST') return json(response, closeYear(user, close[1]));
    const person = /^\/people\/(\d+)$/.exec(path);
    if (person && method === 'GET') return json(response, personHistory(user, person[1]));
    if (person && method === 'PUT') return json(response, updatePerson(user, person[1], await body(request)));
    const cls = /^\/classes\/(\d+)(?:\/(enroll|sessions|assessments|teachers|policy|attendance|marks|settings))?$/.exec(path);
    if (cls && !cls[2] && method === 'GET') return json(response, transaction(() => classDetail(user, cls[1]), { readOnly: true }));
    if (cls && cls[2] && (['attendance', 'marks'].includes(cls[2]) ? method === 'PUT' : method === 'POST')) {
      return json(response, changeClass(user, cls[1], cls[2], await body(request)));
    }
    throw new AcademicError('Không tìm thấy chức năng giáo lý.', 404);
  } catch (error) {
    if ([1555, 2067].includes(error.errcode)) throw new AcademicError('Bản ghi trùng với dữ liệu hiện có.', 409);
    if ([275, 787, 1811].includes(error.errcode)) throw new AcademicError('Dữ liệu vi phạm ràng buộc lớp, năm hoặc thang điểm.', 409);
    throw error;
  }
}
