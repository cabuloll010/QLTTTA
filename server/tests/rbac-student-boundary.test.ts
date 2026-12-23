import bcrypt from 'bcrypt';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';

// Kiểm thử ranh giới RBAC cho vai trò STUDENT: không được xem thu chi, P&L, chi phí, bảng lương,
// danh sách học viên toàn trung tâm hoặc hỏi AI dữ liệu toàn chuỗi.
const api = createApp();
const password = 'StudentBoundary!2026';
const key = randomUUID().slice(0, 8).toUpperCase();
const email = (p: string) => `${p}.${key.toLowerCase()}@example.invalid`;
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
const ip = () => `10.${Math.floor(Math.random() * 200) + 1}.${Math.floor(Math.random() * 200) + 1}.${Math.floor(Math.random() * 200) + 1}`;

const userIds: string[] = [];
const roleIds: string[] = [];
const branchIds: string[] = [];
const studentProfileIds: string[] = [];
let studentToken = '';
let studentId = '';
let otherStudentId = '';
let branchId = '';

async function login(prefix: string): Promise<string> {
  const response = await request(api).post('/api/auth/login').set('X-Forwarded-For', ip()).send({ email: email(prefix), password });
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  return response.body.data.accessToken as string;
}

beforeAll(async () => {
  expect(process.env.DATABASE_URL ?? '').toContain('meridian_erp_e2e');
  // Dùng đúng ma trận STUDENT của seed để kiểm tra quyền thật, không tự chế quyền.
  const studentRole = await prisma.role.findUniqueOrThrow({ where: { code: 'STUDENT' } });
  roleIds.push(studentRole.id);
  const branch = await prisma.branch.create({ data: { code: `RBS${key}`, name: 'Cơ sở kiểm thử ranh giới', address: '9 Đường Ranh Giới, TP.HCM', phone: '02837990001' } });
  branchId = branch.id; branchIds.push(branch.id);

  const me = await prisma.user.create({ data: { email: email('me'), fullName: `Học viên ranh giới ${key}`, passwordHash: await bcrypt.hash(password, 10), branchId, userRoles: { create: [{ roleId: studentRole.id }] } } });
  userIds.push(me.id);
  const myProfile = await prisma.studentProfile.create({ data: { userId: me.id, studentCode: `RBM${key}` } });
  studentId = myProfile.id; studentProfileIds.push(myProfile.id);

  const other = await prisma.user.create({ data: { email: email('other'), fullName: `Học viên khác ${key}`, passwordHash: await bcrypt.hash(password, 10), branchId } });
  userIds.push(other.id);
  const otherProfile = await prisma.studentProfile.create({ data: { userId: other.id, studentCode: `RBO${key}` } });
  otherStudentId = otherProfile.id; studentProfileIds.push(otherProfile.id);

  // Tài khoản STUDENT đăng nhập qua email thật của kịch bản ranh giới.
  studentToken = await login('me');
});

afterAll(async () => {
  await prisma.refreshToken.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.studentProfile.deleteMany({ where: { id: { in: studentProfileIds } } });
  await prisma.userRole.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.updateMany({ where: { id: { in: userIds } }, data: { status: 'INACTIVE' } });
  await prisma.branch.deleteMany({ where: { id: { in: branchIds } } });
});

describe('RBAC ranh giới cho STUDENT — thu chi, P&L, lương, danh sách học viên, AI', () => {
  it('chặn 403 toàn bộ endpoint thu chi / P&L / chi phí', async () => {
    const from = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    const to = new Date().toISOString().slice(0, 10);
    const profit = await request(api).get(`/api/finance/reports/profit?from=${from}&to=${to}`).set(auth(studentToken));
    expect(profit.status, JSON.stringify(profit.body)).toBe(403);
    expect(profit.body.error.code).toBe('FORBIDDEN');

    const expenses = await request(api).get(`/api/finance/expenses?branchId=${branchId}`).set(auth(studentToken));
    expect(expenses.status, JSON.stringify(expenses.body)).toBe(403);

    const createExpense = await request(api).post('/api/finance/expenses').set(auth(studentToken)).send({ branchId, category: 'OTHER', title: 'Thử quyền', amount: 1000, expenseDate: new Date().toISOString() });
    expect(createExpense.status).toBe(403);

    const exportRevenue = await request(api).get('/api/reports/revenue/export?format=xlsx').set(auth(studentToken));
    expect(exportRevenue.status).toBe(403);
  });

  it('chặn 403 bảng lương toàn chi nhánh và chốt lương', async () => {
    const list = await request(api).get('/api/payroll?monthKey=2026-12').set(auth(studentToken));
    // STUDENT không có payroll.view_own nên bị chặn ngay ở RBAC.
    expect(list.status).toBe(403);
    const finalize = await request(api).post('/api/payroll/finalize').set(auth(studentToken)).send({ monthKey: '2026-12' });
    expect(finalize.status).toBe(403);
    const teachingLogs = await request(api).get('/api/payroll/teaching-logs?monthKey=2026-12').set(auth(studentToken));
    expect(teachingLogs.status).toBe(403);
  });

  it('chặn 403 danh sách học viên toàn trung tâm nhưng cho xem hồ sơ của chính mình', async () => {
    const list = await request(api).get('/api/students').set(auth(studentToken));
    expect(list.status, JSON.stringify(list.body)).toBe(403);

    const own = await request(api).get(`/api/students/${studentId}`).set(auth(studentToken));
    expect(own.status, JSON.stringify(own.body)).toBe(200);
    expect(own.body.data.student.id).toBe(studentId);
  });

  it('chặn 403 danh sách lớp/ghi danh dùng để tạo ghi danh (enrollments/options)', async () => {
    const options = await request(api).get('/api/enrollments/options').set(auth(studentToken));
    expect(options.status, JSON.stringify(options.body)).toBe(403);
    // Danh sách ghi danh của chính mình vẫn xem được.
    const own = await request(api).get('/api/enrollments').set(auth(studentToken));
    expect(own.status).toBe(200);
    expect(own.body.data.enrollments).toEqual([]);
  });

  it('chống IDOR: STUDENT không xem được hồ sơ học viên khác', async () => {
    const other = await request(api).get(`/api/students/${otherStudentId}`).set(auth(studentToken));
    expect(other.status).toBe(403);
  });

  it('AI Text-to-SQL bị chặn 403 với STUDENT (kể cả khi có ai.chatbot)', async () => {
    const samples = await request(api).get('/api/ai/text-to-sql/samples').set(auth(studentToken));
    expect(samples.status).toBe(403);
    const query = await request(api).post('/api/ai/text-to-sql').set(auth(studentToken)).send({ question: 'Doanh thu chi nhánh tháng này là bao nhiêu?' });
    expect(query.status, JSON.stringify(query.body)).toBe(403);
  });

  it('không có token trả 401 cho các endpoint thu chi', async () => {
    expect((await request(api).get('/api/finance/reports/profit')).status).toBe(401);
  });
});
