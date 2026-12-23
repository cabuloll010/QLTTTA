import bcrypt from 'bcrypt';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';
const api = createApp(); const key = randomUUID().slice(0, 8).toUpperCase(); const password = 'ExpenseTest!2026';
const roleIds: string[] = []; const userIds: string[] = []; const branchIds: string[] = []; const courses: string[] = []; const teachers: string[] = []; const students: string[] = []; const classes: string[] = []; const enrollments: string[] = []; const invoices: string[] = []; const payments: string[] = []; const expenses: string[] = []; const payrolls: string[] = [];
let branchA = ''; let branchB = ''; let managerToken = ''; let branchBToken = ''; let accountantToken = ''; let courseA = ''; let courseB = ''; let enrollmentA = ''; let expenseId = ''; let month = '';
const email = (p: string) => `${p}.${key.toLowerCase()}@example.invalid`; const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
async function role(label: string, permissions: string[]) { const ps = await prisma.permission.findMany({ where: { code: { in: permissions } }, select: { id: true } }); expect(ps).toHaveLength(permissions.length); const row = await prisma.role.create({ data: { code: `EX_${key}_${label}`, name: `Kiểm thử thu chi ${label}`, rolePermissions: { create: ps.map(p => ({ permissionId: p.id })) } } }); roleIds.push(row.id); return row.id; }
async function user(p: string, roleId: string, branchId: string | null) { const u = await prisma.user.create({ data: { email: email(p), fullName: `Nhân sự ${p} ${key}`, passwordHash: await bcrypt.hash(password, 10), branchId, userRoles: { create: [{ roleId }] } } }); userIds.push(u.id); return u.id; }
async function login(p: string) { const r = await request(api).post('/api/auth/login').set('X-Forwarded-For', `10.${Math.floor(Math.random()*200)+1}.${Math.floor(Math.random()*200)+1}.${Math.floor(Math.random()*200)+1}`).send({ email: email(p), password }); expect(r.status).toBe(200); return r.body.data.accessToken as string; }

beforeAll(async () => {
  expect(process.env.DATABASE_URL ?? '').toContain('meridian_erp_e2e');
  const managerRole = await role('MGR', ['finance.view', 'finance.pnl_view', 'finance.expense_manage', 'finance.export', 'system.manage']); const branchRole = await role('BRANCH', ['finance.view', 'finance.pnl_view', 'finance.expense_manage', 'finance.export']); const accountRole = await role('ACC', ['finance.view', 'finance.pnl_view', 'finance.expense_manage']);
  const a = await prisma.branch.create({ data: { code: `EA${key}`, name: 'Cơ sở thu chi A', address: '1 Đường Thu Chi, TP.HCM', phone: '02837010001' } }); const b = await prisma.branch.create({ data: { code: `EB${key}`, name: 'Cơ sở thu chi B', address: '2 Đường Thu Chi, TP.HCM', phone: '02837010002' } }); branchA = a.id; branchB = b.id; branchIds.push(a.id,b.id);
  await user('manager', managerRole, null); await user('branch', branchRole, branchA); await user('accountant', accountRole, branchA);
  managerToken = await login('manager'); branchBToken = await login('branch'); accountantToken = await login('accountant');
  const course1 = await prisma.course.create({ data: { code: `ECA${key}`, name: 'Khóa thu chi A', track: 'COMMUNICATION', levelFrom: 'A1', levelTo: 'A2', totalSessions: 10, tuitionFee: 1000000 } }); const course2 = await prisma.course.create({ data: { code: `ECB${key}`, name: 'Khóa thu chi B', track: 'IELTS', levelFrom: 'B1', levelTo: 'B2', totalSessions: 10, tuitionFee: 2000000 } }); courses.push(course1.id,course2.id); courseA=course1.id; courseB=course2.id;
  const teacherUser = await prisma.user.create({ data: { email: email('teacher'), fullName: `Giảng viên ${key}`, passwordHash: await bcrypt.hash(password,10), branchId: branchA } }); userIds.push(teacherUser.id); const teacher = await prisma.teacherProfile.create({ data: { userId: teacherUser.id, teacherCode: `ET${key}`, hourlyRate: 200000 } }); teachers.push(teacher.id);
  const studentUser = await prisma.user.create({ data: { email: email('student'), fullName: `Học viên ${key}`, passwordHash: await bcrypt.hash(password,10), branchId: branchA } }); userIds.push(studentUser.id); const student = await prisma.studentProfile.create({ data: { userId: studentUser.id, studentCode: `ES${key}` } }); students.push(student.id);
  const cls = await prisma.class.create({ data: { code: `ECL${key}`, name: 'Lớp thu chi', branchId: branchA, courseId: courseA, mainTeacherId: teacher.id, maxStudents: 10, minStudents: 1, startDate: new Date(), endDate: new Date(Date.now()+10*86400000), status: 'OPEN' } }); classes.push(cls.id);
  const enrollment = await prisma.enrollment.create({ data: { studentId: student.id, classId: cls.id, tuitionBase: 1000000, finalTuition: 1000000, sessionsBought: 10 } }); enrollments.push(enrollment.id); enrollmentA = enrollment.id;
  const invoice = await prisma.invoice.create({ data: { invoiceNumber: `EI-${key}`, branchId: branchA, enrollmentId: enrollment.id, subtotal: 1000000, totalAmount: 1000000, paidAmount: 400000, status: 'PARTIAL', dueDate: new Date() } }); invoices.push(invoice.id);
  const payment = await prisma.payment.create({ data: { invoiceId: invoice.id, refCode: `EP-${key}`, method: 'BANK_TRANSFER', amount: 400000, status: 'PAID', paidAt: new Date() } }); payments.push(payment.id);
  const now = new Date(); month = `${now.getUTCFullYear()}-${String(now.getUTCMonth()+1).padStart(2,'0')}`;
  await prisma.payroll.create({ data: { branchId: branchA, teacherId: teacher.id, monthKey: month, totalHours: 2, baseSalary: 300000, netPay: 300000, status: 'APPROVED' } }).then(row => payrolls.push(row.id));
});

afterAll(async () => {
  await prisma.auditLog.deleteMany({ where: { entity: 'Expense', entityId: { in: expenses } } }).catch(() => undefined);
  await prisma.expense.deleteMany({ where: { id: { in: expenses } } }); await prisma.payroll.deleteMany({ where: { id: { in: payrolls } } }); await prisma.payment.deleteMany({ where: { id: { in: payments } } }); await prisma.invoice.deleteMany({ where: { id: { in: invoices } } }); await prisma.enrollment.deleteMany({ where: { id: { in: enrollments } } }); await prisma.class.deleteMany({ where: { id: { in: classes } } }); await prisma.teacherProfile.deleteMany({ where: { id: { in: teachers } } }); await prisma.studentProfile.deleteMany({ where: { id: { in: students } } }); await prisma.course.deleteMany({ where: { id: { in: courses } } }); await prisma.refreshToken.deleteMany({ where: { userId: { in: userIds } } }); await prisma.userRole.deleteMany({ where: { userId: { in: userIds } } }); await prisma.user.updateMany({ where: { id: { in: userIds } }, data: { status: 'INACTIVE' } }); await prisma.branch.deleteMany({ where: { id: { in: branchIds } } }); await prisma.role.deleteMany({ where: { id: { in: roleIds } } });
});

describe('Lát 5.4 — Thu chi và lợi nhuận ròng', () => {
  it('tạo/sửa khoản chi, chặn IDOR và tổng hợp doanh thu/công nợ/chi phí/lương', async () => {
    const created = await request(api).post('/api/finance/expenses').set(auth(accountantToken)).send({ branchId: branchA, category: 'UTILITY', title: 'Điện nước kiểm thử', amount: 100000, expenseDate: new Date().toISOString(), note: 'Hóa đơn tháng này' });
    expect(created.status, JSON.stringify(created.body)).toBe(201); expenseId = created.body.data.expense.id; expenses.push(expenseId); expect(created.body.data.expense.amount).toBe('100000');
    expect((await request(api).post('/api/finance/expenses').set(auth(accountantToken)).send({ branchId: branchB, category: 'RENT', title: 'Chi phí ngoài cơ sở', amount: 5, expenseDate: new Date().toISOString() })).status).toBe(403);
    expect((await request(api).get(`/api/finance/expenses?branchId=${branchB}`).set(auth(branchBToken))).status).toBe(403);
    const updated = await request(api).put(`/api/finance/expenses/${expenseId}`).set(auth(accountantToken)).send({ amount: 120000, note: 'Đã đối chiếu' }); expect(updated.status).toBe(200); expect(updated.body.data.expense.amount).toBe('120000');
    const report = await request(api).get(`/api/finance/reports/profit?branchId=${branchA}&from=${new Date(Date.now()-86400000).toISOString().slice(0,10)}&to=${new Date(Date.now()+86400000).toISOString().slice(0,10)}&periodType=MONTH`).set(auth(managerToken));
    expect(report.status, JSON.stringify(report.body)).toBe(200); expect(report.body.data.totals.collected).toBe('400000'); expect(report.body.data.totals.receivable).toBe('600000'); expect(report.body.data.totals.expenses).toBe('120000'); expect(report.body.data.totals.payroll).toBe('300000'); expect(report.body.data.byBranch.find((r: { branchId: string }) => r.branchId === branchA).netProfit).toBe('580000'); expect(report.body.data.byCourse.some((r: { courseId: string }) => r.courseId === courseA)).toBe(true);
    expect((await request(api).get('/api/finance/reports/profit').set(auth(accountantToken))).status).toBe(200);
    expect((await request(api).delete(`/api/finance/expenses/${expenseId}`).set(auth(accountantToken))).status).toBe(200);
  });
});
