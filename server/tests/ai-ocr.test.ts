import bcrypt from 'bcrypt';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const createMock = vi.fn();
vi.mock('openai', () => ({ default: class MockOpenAI { chat = { completions: { create: (...args: unknown[]) => createMock(...args) } }; } }));

let createApp: typeof import('../src/app').createApp;
let prisma: typeof import('../src/config/prisma').prisma;
let api: ReturnType<typeof import('../src/app').createApp>;
let resetAiClientForTests: typeof import('../src/utils/aiClient').resetAiClientForTests;
let resolveStoredFile: typeof import('../src/middlewares/upload').resolveStoredFile;
const suffix = randomUUID().slice(0, 8).toUpperCase();
const password = 'OcrTest!2026';
const roleIds: string[] = [];
const userIds: string[] = [];
const branchIds: string[] = [];
const profileIds: string[] = [];
const classIds: string[] = [];
const enrollmentIds: string[] = [];
const invoiceIds: string[] = [];
const paymentIds: string[] = [];
const trackedFiles: string[] = [];
let accountantToken = '';
let teacherToken = '';
let studentToken = '';
let paymentId = '';
let paymentStatus = '';
let accountantUserId = '';
const email = (label: string) => `${label}.${suffix.toLowerCase()}@example.invalid`;
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jBf8AAAAASUVORK5CYII=', 'base64');
const fakePng = Buffer.from('not a real png image', 'utf8');
function mockResponse(content: string) { return { choices: [{ message: { content } }], usage: { prompt_tokens: 25, completion_tokens: 30 } }; }
async function makeRole(label: string, permissions: string[]) {
  const rows = await prisma.permission.findMany({ where: { code: { in: permissions } }, select: { id: true } });
  expect(rows).toHaveLength(permissions.length);
  const role = await prisma.role.create({ data: { code: `AIO_${suffix}_${label}`, name: `Vai trò OCR ${label}`, rolePermissions: { create: rows.map((row) => ({ permissionId: row.id })) } } });
  roleIds.push(role.id);
  return role.id;
}
async function makeUser(label: string, roleId: string, branchId: string | null) {
  const row = await prisma.user.create({ data: { email: email(label), fullName: `Nhân sự OCR ${label}`, passwordHash: await bcrypt.hash(password, 10), branchId, userRoles: { create: [{ roleId }] } } });
  userIds.push(row.id);
  const login = await request(api).post('/api/auth/login').set('X-Forwarded-For', `10.${Math.floor(Math.random() * 190) + 20}.${Math.floor(Math.random() * 190) + 20}.${Math.floor(Math.random() * 190) + 20}`).send({ email: email(label), password });
  expect(login.status).toBe(200);
  return { id: row.id, token: login.body.data.accessToken as string };
}

beforeAll(async () => {
  expect(process.env.DATABASE_URL ?? '').toContain('meridian_erp_e2e');
  process.env.AI_BASE_URL = 'http://ai.test.invalid/v1';
  process.env.AI_API_KEY = 'test-key';
  process.env.AI_MODEL_DEFAULT = 'bee-tok/deepseek-v4.1-flash-1214';
  ({ createApp } = await import('../src/app'));
  ({ prisma } = await import('../src/config/prisma'));
  ({ resetAiClientForTests } = await import('../src/utils/aiClient'));
  ({ resolveStoredFile } = await import('../src/middlewares/upload'));
  api = createApp();
  const accountantRole = await makeRole('ACCOUNTANT', ['ai.ocr', 'finance.invoice_manage']);
  const teacherRole = await makeRole('TEACHER', ['ai.ocr', 'attendance.manage']);
  const studentRole = await makeRole('STUDENT', ['lms.view']);
  const branch = await prisma.branch.create({ data: { code: `OC${suffix}`, name: `Cơ sở OCR ${suffix}`, address: '14 Đường Kiểm Thử', phone: '02837030511' } });
  branchIds.push(branch.id);
  const accountant = await makeUser('accountant', accountantRole, branch.id);
  const teacher = await makeUser('teacher', teacherRole, branch.id);
  const student = await makeUser('student', studentRole, branch.id);
  accountantToken = accountant.token;
  accountantUserId = accountant.id;
  teacherToken = teacher.token;
  studentToken = student.token;
  const course = await prisma.course.create({ data: { code: `OC${suffix}`, name: 'Khóa OCR', track: 'TOEIC', levelFrom: 'A1', levelTo: 'A2', totalSessions: 2, tuitionFee: 1000000 } });
  const teacherProfile = await prisma.teacherProfile.create({ data: { userId: teacher.id, teacherCode: `OT${suffix}`, hourlyRate: 300000 } });
  const studentProfile = await prisma.studentProfile.create({ data: { userId: student.id, studentCode: `OS${suffix}` } });
  profileIds.push(teacherProfile.id, studentProfile.id);
  const cls = await prisma.class.create({ data: { code: `OCL${suffix}`, name: 'Lớp OCR', branchId: branch.id, courseId: course.id, mainTeacherId: teacherProfile.id, maxStudents: 10, minStudents: 1, startDate: new Date(), endDate: new Date(Date.now() + 30 * 86400000), status: 'OPEN' } });
  classIds.push(cls.id);
  const enrollment = await prisma.enrollment.create({ data: { studentId: studentProfile.id, classId: cls.id, tuitionBase: 1000000, finalTuition: 1000000, sessionsBought: 2 } });
  enrollmentIds.push(enrollment.id);
  const invoice = await prisma.invoice.create({ data: { invoiceNumber: `OI-${suffix}`, branchId: branch.id, enrollmentId: enrollment.id, subtotal: 1000000, totalAmount: 1000000, dueDate: new Date(Date.now() + 86400000), status: 'UNPAID' } });
  invoiceIds.push(invoice.id);
  const payment = await prisma.payment.create({ data: { invoiceId: invoice.id, refCode: `OR-${suffix}`, method: 'BANK_TRANSFER', amount: 1000000 } });
  paymentIds.push(payment.id);
  paymentId = payment.id;
  paymentStatus = payment.status;
});
beforeEach(() => { createMock.mockReset(); resetAiClientForTests(); });
afterAll(async () => {
  for (const file of trackedFiles) { try { await fs.promises.unlink(resolveStoredFile(file)); } catch { /* best effort */ } }
  await prisma.aiQueryLog.deleteMany({ where: { userId: { in: userIds }, feature: 'OCR' } });
  await prisma.attendance.deleteMany({ where: { enrollmentId: { in: enrollmentIds } } });
  await prisma.payment.deleteMany({ where: { id: { in: paymentIds } } });
  await prisma.invoice.deleteMany({ where: { id: { in: invoiceIds } } });
  await prisma.enrollment.deleteMany({ where: { id: { in: enrollmentIds } } });
  await prisma.class.deleteMany({ where: { id: { in: classIds } } });
  await prisma.teacherProfile.deleteMany({ where: { id: { in: profileIds } } });
  await prisma.studentProfile.deleteMany({ where: { id: { in: profileIds } } });
  await prisma.course.deleteMany({ where: { code: `OC${suffix}` } });
  await prisma.refreshToken.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.userRole.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.updateMany({ where: { id: { in: userIds } }, data: { status: 'INACTIVE' } });
  await prisma.rolePermission.deleteMany({ where: { roleId: { in: roleIds } } });
  await prisma.role.deleteMany({ where: { id: { in: roleIds } } });
  await prisma.branch.deleteMany({ where: { id: { in: branchIds } } });
});

describe('Lát 6.6 — OCR ảnh biên lai và phiếu điểm danh', () => {
  it('kiểm tra magic bytes, RBAC, validate nội dung OCR và lưu receipt draft không settle Payment', async () => {
    expect((await request(api).post(`/api/ai/ocr/payments/${paymentId}`).set(auth(studentToken)).attach('file', png, { filename: 'bien-lai.png', contentType: 'image/png' })).status).toBe(403);
    const fake = await request(api).post(`/api/ai/ocr/payments/${paymentId}`).set(auth(accountantToken)).attach('file', fakePng, { filename: 'gia.png', contentType: 'image/png' });
    expect(fake.status).toBe(400);
    createMock.mockImplementationOnce(async (payload: unknown) => {
      const call = payload as { messages: Array<{ content: unknown }> };
      const content = call.messages[1]?.content as Array<{ type: string; image_url?: { url: string } }>;
      expect(content.some((part) => part.type === 'image_url' && part.image_url?.url.startsWith('data:image/png;base64,'))).toBe(true);
      return mockResponse(JSON.stringify({ amount: 1000000, transactionRef: `OR-${suffix}`, paidAt: '2026-12-22', accountName: 'MERIDIAN ENGLISH', accountNumber: '12345678', bankName: 'Ngân hàng kiểm thử', confidence: 0.95, notes: [] }));
    });
    const result = await request(api).post(`/api/ai/ocr/payments/${paymentId}`).set(auth(accountantToken)).attach('file', png, { filename: 'biên-lai.png', contentType: 'image/png' });
    expect(result.status, JSON.stringify(result.body)).toBe(200);
    expect(result.body.data.reviewRequired).toBe(true);
    expect(result.body.data.payment.status).toBe(paymentStatus);
    expect(result.body.data.draft.status).toBe('DRAFT');
    expect(result.body.data.draft.extracted.amount).toBe(1000000);
    const path = result.body.data.payment.receiptImgUrl as string;
    trackedFiles.push(path);
    expect(fs.existsSync(resolveStoredFile(path))).toBe(true);
    const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
    expect(payment?.status).toBe(paymentStatus);
    expect(payment?.ocrExtracted).not.toBeNull();
    expect(payment?.paidAt).toBeNull();
    const audit = await prisma.auditLog.findFirst({ where: { actorId: accountantUserId, action: 'AI_PAYMENT_RECEIPT_OCR_DRAFTED', entityId: paymentId } });
    expect(audit).not.toBeNull();
  });

  it('OCR phiếu điểm danh chỉ trả nháp, không tạo Attendance và yêu cầu kiểm tra thủ công', async () => {
    createMock.mockResolvedValueOnce(mockResponse(JSON.stringify({ sessionDate: '2026-12-22', className: 'Lớp OCR', students: [{ studentCode: `OS${suffix}`, fullName: 'Nguyễn Minh Anh', status: 'PRESENT', confidence: 0.9 }], notes: [] })));
    const result = await request(api).post('/api/ai/ocr/attendance').set(auth(teacherToken)).attach('file', png, { filename: 'diem-danh.png', contentType: 'image/png' });
    expect(result.status, JSON.stringify(result.body)).toBe(201);
    expect(result.body.data.reviewRequired).toBe(true);
    expect(result.body.data.draft.status).toBe('DRAFT');
    expect(result.body.data.draft.extracted.students).toHaveLength(1);
    trackedFiles.push(result.body.data.draft.storagePath as string);
    expect(await prisma.attendance.count({ where: { enrollmentId: { in: enrollmentIds } } })).toBe(0);
    expect(createMock).toHaveBeenCalledTimes(1);
  });

  it('chặn upload thiếu file hoặc file quá lớn', async () => {
    const noFile = await request(api).post('/api/ai/ocr/attendance').set(auth(teacherToken));
    expect(noFile.status).toBe(400);
    const big = Buffer.alloc(10 * 1024 * 1024 + 1, 0);
    const large = await request(api).post('/api/ai/ocr/attendance').set(auth(teacherToken)).attach('file', big, { filename: 'lon.png', contentType: 'image/png' });
    expect(large.status).toBe(413);
  });
});
