import { run } from '../database.mjs';

export const academicAccounts = [
  { email: 'minh.anh@example.test', name: 'Cha Nghĩa', role: 'admin', label: 'Cha Nghĩa · Quản trị viên mẫu' },
  { email: 'hanh.chinh@example.test', name: 'Anh Nhân', role: 'staff', label: 'Anh Nhân · Ban hành chính mẫu' },
  { email: 'glv01@example.test', name: 'Anh Khôi', role: 'teacher', label: 'Anh Khôi · Giáo lý viên Thiếu 3' },
];

export function nameAcademicAccounts() {
  for (const { email, name, role } of academicAccounts) {
    run(`INSERT INTO users(email,name,role) VALUES(?,?,?) ON CONFLICT(email) DO UPDATE SET name=excluded.name`, email, name, role);
  }
}
