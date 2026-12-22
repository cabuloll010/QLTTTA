import bcrypt from 'bcrypt';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const createMock = vi.fn();
vi.mock('openai', () => ({ default: class MockOpenAI { chat = { completions: { create: (...args: unknown[]) => createMock(...args) } }; } }));

let createApp: typeof import('../src/app').createApp;
let prisma: typeof import('../src/config/prisma').prisma;
let api: ReturnType<typeof import('../src/app').createApp>;
let resetAiClientForTests: typeof import('../src/utils/aiClient').resetAiClientForTests;
const suffix = randomUUID().slice(0, 8).toUpperCase();
const password = 'AnalyticsTest!2026';
const roleIds: string[] = [];
const userIds: string[] = [];
const branchIds: string[] = [];
const profileIds: string[] = [];
const courseIds: string[] = [];
const classIds: string[] = [];
const roomIds: string[] = [];
const sessionIds: string[] = [];
const invoiceIds: string[] = [];
const enrollmentIds: string[] = [];
const paymentIds: string[] = [];
const attempts: string[] = [];
let adminToken = '';
let scopedToken = '';
let otherScopedToken = '';
let deniedToken = '';
let placementAttemptId = '';
let enrollmentId = '';
let adminUserId = '';
let scopedUserId = '';
let branchId = '';
const email = (label: string) => `${label}.${suffix.toLowerCase()}@example.invalid`;
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
function mockResponse(content: string) { return { choices: [{ message: { content } }], usage: { prompt_tokens: 30, completion_tokens: 50 } }; }
async function makeRole(label: string, permissions: string[]) {
  const rows = await prisma.permission.findMany({ where: { code: { in: permissions } }, select: { id: true } });
  expect(rows).toHaveLength(permissions.length);
  const role = await prisma.role.create({ data: { code: `AIA_${suffix}_${label}`, name: `Vai trò AI phân tích ${label}`, rolePermissions: { create: rows.map((row) => ({ permissionId: row.id })) } } });
  roleIds.push(role.id);
  return role.id;
}
async function makeUser(label: string, roleId: string, location: string | null) {
  const row = await prisma.user.create({ data: { email: email(label), fullName: `Nhân sự phân tích ${label}`, passwordHash: await bcrypt.hash(password, 10), branchId: location, userRoles: { create: [{ roleId }] } } });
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
  api = createApp();
  const adminRole = await makeRole('ADMIN', ['system.manage']);
  const scopedRole = await makeRole('SCOPED', ['ai.forecast', 'ai.dropout_risk']);
  const deniedRole = await makeRole('DENIED', ['crm.view']);
  const branch = await prisma.branch.create({ data: { code: `AN${suffix}`, name: `Cơ sở phân tích ${suffix}`, address: '15 Đường Kiểm Thử', phone: '02837030521' } });
  const otherBranch = await prisma.branch.create({ data: { code: `AX${suffix}`, name: `Cơ sở ngoài phạm vi ${suffix}`, address: '16 Đường Kiểm Thử', phone: '02837030522' } });
  branchIds.push(branch.id, otherBranch.id);
  branchId = branch.id;
  const admin = await makeUser('admin', adminRole, null);
  const scoped = await makeUser('scoped', scopedRole, branch.id);
  const otherScoped = await makeUser('other-scoped', scopedRole, otherBranch.id);
  const denied = await makeUser('denied', deniedRole, branch.id);
  adminToken = admin.token; adminUserId = admin.id; scopedToken = scoped.token; scopedUserId = scoped.id; otherScopedToken = otherScoped.token; deniedToken = denied.token;
  const course = await prisma.course.create({ data: { code: `AC${suffix}`, name: 'Khóa gợi ý A2', track: 'COMMUNICATION', levelFrom: 'A1', levelTo: 'A2', totalSessions: 12, tuitionFee: 2400000 } });
  courseIds.push(course.id);
  const teacher = await prisma.teacherProfile.create({ data: { userId: admin.id, teacherCode: `AT${suffix}`, hourlyRate: 300000 } });
  profileIds.push(teacher.id);
  const studentUser = await makeUser('student', deniedRole, branch.id);
  const student = await prisma.studentProfile.create({ data: { userId: studentUser.id, studentCode: `AS${suffix}` } });
  profileIds.push(student.id);
  const room = await prisma.room.create({ data: { branchId, code: `AR${suffix}`, name: 'Phòng phân tích', floor: 1, capacity: 12 } });
  roomIds.push(room.id);
  const cls = await prisma.class.create({ data: { code: `ACL${suffix}`, name: 'Lớp phân tích', branchId, courseId: course.id, mainTeacherId: teacher.id, maxStudents: 10, minStudents: 1, startDate: new Date(), endDate: new Date(Date.now() + 30 * 86400000), status: 'OPEN' } });
  classIds.push(cls.id);
  const enrollment = await prisma.enrollment.create({ data: { studentId: student.id, classId: cls.id, tuitionBase: 2400000, finalTuition: 2400000, sessionsBought: 12 } });
  enrollmentIds.push(enrollment.id);
  enrollmentId = enrollment.id;
  for (let number = 1; number <= 4; number += 1) {
    const session = await prisma.classSession.create({ data: { classId: cls.id, roomId: room.id, teacherId: teacher.id, sessionNumber: number, sessionDate: new Date(Date.now() - number * 86400000), startTime: '10:00', endTime: '11:00' } });
    sessionIds.push(session.id);
    await prisma.attendance.create({ data: { sessionId: session.id, enrollmentId, status: 'ABSENT' } });
  }
  await prisma.grade.createMany({ data: [{ enrollmentId, assessment: 'MIDTERM', skill: 'WRITING', score: 8 }, { enrollmentId, assessment: 'FINAL', skill: 'WRITING', score: 5 }] });
  const invoice = await prisma.invoice.create({ data: { invoiceNumber: `AI-${suffix}`, branchId, enrollmentId, subtotal: 2400000, totalAmount: 2400000, dueDate: new Date(Date.now() + 86400000), status: 'UNPAID' } });
  invoiceIds.push(invoice.id);
  const payment = await prisma.payment.create({ data: { invoiceId: invoice.id, refCode: `AP-${suffix}`, method: 'BANK_TRANSFER', amount: 1000000, status: 'PAID', paidAt: new Date() } });
  paymentIds.push(payment.id);
  const exam = await prisma.exam.findFirst({ where: { type: 'PLACEMENT' }, select: { id: true } });
  if (!exam) throw new Error('E2E seed must include a placement exam');
  const attempt = await prisma.placementAttempt.create({ data: { examId: exam.id, candidateName: 'Nguyễn Minh Anh', candidatePhone: `090${suffix.replace(/\D/g, '').padEnd(7, '0').slice(0, 7)}`, answersJson: {}, totalScore: 55, recommendedLevel: 'A2', skillScoresJson: { LISTENING: { score: 5 }, WRITING: { score: 6 } }, submittedAt: new Date() } });
  attempts.push(attempt.id);
  placementAttemptId = attempt.id;
});
beforeEach(() => { createMock.mockReset(); resetAiClientForTests(); });
afterAll(async () => {
  await prisma.aiQueryLog.deleteMany({ where: { userId: { in: userIds }, feature: { in: ['ROADMAP', 'DROPOUT', 'FORECAST'] } } });
  await prisma.placementAttempt.deleteMany({ where: { id: { in: attempts } } });
  await prisma.payment.deleteMany({ where: { id: { in: paymentIds } } });
  await prisma.invoice.deleteMany({ where: { id: { in: invoiceIds } } });
  await prisma.grade.deleteMany({ where: { enrollmentId: { in: enrollmentIds } } });
  await prisma.attendance.deleteMany({ where: { enrollmentId: { in: enrollmentIds } } });
  await prisma.enrollment.deleteMany({ where: { id: { in: enrollmentIds } } });
  await prisma.classSession.deleteMany({ where: { id: { in: sessionIds } } });
  await prisma.class.deleteMany({ where: { id: { in: classIds } } });
  await prisma.room.deleteMany({ where: { id: { in: roomIds } } });
  await prisma.teacherProfile.deleteMany({ where: { id: { in: profileIds } } });
  await prisma.studentProfile.deleteMany({ where: { id: { in: profileIds } } });
  await prisma.course.deleteMany({ where: { id: { in: courseIds } } });
  await prisma.refreshToken.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.userRole.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.updateMany({ where: { id: { in: userIds } }, data: { status: 'INACTIVE' } });
  await prisma.rolePermission.deleteMany({ where: { roleId: { in: roleIds } } });
  await prisma.role.deleteMany({ where: { id: { in: roleIds } } });
  await prisma.branch.deleteMany({ where: { id: { in: branchIds } } });
});

describe('Lát 6.7 — Roadmap, dropout risk và forecast', () => {
  it('roadmap chỉ tham chiếu khóa học thật, lưu nháp, chặn RBAC và scope', async () => {
    createMock.mockResolvedValueOnce(mockResponse(JSON.stringify({ summary: 'Bắt đầu với trình độ A2.', recommendations: [{ courseId: courseIds[0], reason: 'Phù hợp A2', priority: 1 }], nextSteps: ['Tư vấn xác nhận lịch học.'] })));
    const denied = await request(api).post('/api/ai/roadmap').set(auth(deniedToken)).send({ placementAttemptId });
    expect(denied.status).toBe(403);
    const result = await request(api).post('/api/ai/roadmap').set(auth(adminToken)).send({ placementAttemptId });
    expect(result.status, JSON.stringify(result.body)).toBe(200);
    expect(result.body.data.roadmap.status).toBe('DRAFT');
    const realCourseIds = (await prisma.course.findMany({ where: { isActive: true }, select: { id: true }, take: 200 })).map((c) => c.id);
    for (const item of result.body.data.roadmap.recommendations) expect(realCourseIds).toContain(item.courseId);
    expect(result.body.data.roadmap.recommendations.length).toBeGreaterThan(0);
    const saved = await prisma.placementAttempt.findUnique({ where: { id: placementAttemptId }, select: { aiRoadmapJson: true } });
    expect(saved?.aiRoadmapJson).not.toBeNull();
    const otherLead = await prisma.lead.create({ data: { fullName: 'Lead ngoài cơ sở', phone: `091${suffix.replace(/\D/g, '').padEnd(7, '0').slice(0, 7)}`, branchId: branchIds[1] } });
    const scopedPlacement = await prisma.placementAttempt.create({ data: { examId: (await prisma.exam.findFirst({ where: { type: 'PLACEMENT' }, select: { id: true } }))!.id, candidateName: 'Ứng viên ngoài chi nhánh', candidatePhone: `091${suffix.replace(/\D/g, '').padEnd(7, '0').slice(0, 7)}`, answersJson: {}, leadId: otherLead.id } });
    attempts.push(scopedPlacement.id);
    expect((await request(api).post('/api/ai/roadmap').set(auth(scopedToken)).send({ placementAttemptId: scopedPlacement.id })).status).toBe(403);
  });

  it('tính risk score deterministic từ attendance và lưu trường Enrollment', async () => {
    createMock.mockResolvedValueOnce(mockResponse(JSON.stringify({ explanation: 'Có nhiều buổi vắng và điểm giảm, cần liên hệ sớm.', actions: ['Giáo viên trao đổi với học viên.'] })));
    const denied = await request(api).post('/api/ai/dropout-risk').set(auth(deniedToken)).send({ enrollmentId });
    expect(denied.status).toBe(403);
    const result = await request(api).post('/api/ai/dropout-risk').set(auth(scopedToken)).send({ enrollmentId });
    expect(result.status, JSON.stringify(result.body)).toBe(200);
    expect(result.body.data.risk.riskScore).toBeGreaterThanOrEqual(0);
    expect(result.body.data.risk.riskScore).toBeLessThanOrEqual(100);
    expect(result.body.data.risk.riskScore).toBeGreaterThanOrEqual(40);
    const updated = await prisma.enrollment.findUnique({ where: { id: enrollmentId }, select: { dropoutRiskScore: true, dropoutRiskNote: true } });
    expect(updated?.dropoutRiskScore).toBe(result.body.data.risk.riskScore);
    expect(updated?.dropoutRiskNote).toContain('Giáo viên trao đổi');
    expect((await request(api).post('/api/ai/dropout-risk').set(auth(otherScopedToken)).send({ enrollmentId })).status).toBe(403);
  });

  it('forecast dùng giao dịch thật, branch scope và baseline thống kê trước AI', async () => {
    createMock.mockResolvedValueOnce(mockResponse(JSON.stringify({ explanation: 'Doanh thu dựa trên lịch sử thực thu.', recommendations: ['Theo dõi các lớp lấp đầy thấp.'] })));
    const denied = await request(api).get('/api/ai/forecast?branchId=' + branchIds[1]).set(auth(scopedToken));
    expect(denied.status).toBe(403);
    const result = await request(api).get(`/api/ai/forecast?branchId=${branchId}&months=6`).set(auth(scopedToken));
    expect(result.status, JSON.stringify(result.body)).toBe(200);
    expect(result.body.data.forecast.projectedRevenue).toBeGreaterThanOrEqual(0);
    expect(result.body.data.forecast.monthlyRevenue).toHaveLength(6);
    expect(result.body.data.forecast.explanation).toContain('thực thu');
    const log = await prisma.aiQueryLog.findFirst({ where: { userId: scopedUserId, feature: 'FORECAST' }, orderBy: { createdAt: 'desc' } });
    expect(log?.status).toBe('SUCCESS');
    expect(adminUserId).not.toBe('');
  });
});
