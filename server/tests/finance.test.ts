import bcrypt from 'bcrypt';
import request from 'supertest';
import { createHmac, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';
import { env } from '../src/config/env';

const api = createApp();
const key = randomUUID().slice(0, 8).toUpperCase();
const password = 'FinanceSuite!2026';
const roleIds: string[] = [];
const userIds: string[] = [];
const branchIds: string[] = [];
const courseIds: string[] = [];
const teacherIds: string[] = [];
const studentIds: string[] = [];
const classIds: string[] = [];
const enrollmentIds: string[] = [];
const invoiceIds: string[] = [];
const paymentIds: string[] = [];
const paymentRefCodes: string[] = [];
const voucherIds: string[] = [];
const voucherCodes: string[] = [];
let branchId = '';
let enrollmentId = '';
let managerToken = '';
let branchBToken = '';
let counselorToken = '';
let studentToken = '';
let enrollmentBId = '';
let enrollmentCId = '';
const emailFor = (prefix: string) => `${prefix}.${key.toLowerCase()}@example.invalid`;
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

async function makeRole(label: string, permissions: string[]) {
  const found = await prisma.permission.findMany({ where: { code: { in: permissions } }, select: { id: true } });
  expect(found).toHaveLength(permissions.length);
  const row = await prisma.role.create({ data: { code: `FSUITE_${key}_${label}`, name: `Kiểm thử tài chính ${label}`, rolePermissions: { create: found.map((p) => ({ permissionId: p.id })) } } });
  roleIds.push(row.id);
  return row.id;
}
async function makeUser(prefix: string, roleId: string, branch: string | null) {
  const row = await prisma.user.create({ data: { email: emailFor(prefix), fullName: `Tài khoản tài chính ${prefix} ${key}`, passwordHash: await bcrypt.hash(password, 10), branchId: branch, userRoles: { create: [{ roleId }] } } });
  userIds.push(row.id);
  return row.id;
}
async function login(prefix: string) {
  const response = await request(api).post('/api/auth/login').set('X-Forwarded-For', `10.${Math.floor(Math.random() * 200) + 1}.${Math.floor(Math.random() * 200) + 1}.${Math.floor(Math.random() * 200) + 1}`).send({ email: emailFor(prefix), password });
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  return response.body.data.accessToken as string;
}
function makeVoucherBody(code: string, overrides: Record<string, unknown> = {}) {
  return {
    code, name: `Kiểm thử ưu đãi ${code}`, discountType: 'PERCENT', discountValue: 10, minOrderAmount: 0, usageLimit: 10,
    startsAt: new Date(Date.now() - 60_000).toISOString(), endsAt: new Date(Date.now() + 7 * 86400000).toISOString(), ...overrides,
  };
}
async function createInvoice(enrollment: string, count: number, token: string) {
  const response = await request(api).post('/api/finance/invoices').set(auth(token)).send({ enrollmentId: enrollment, installmentCount: count, intervalDays: 30 });
  expect(response.status, JSON.stringify(response.body)).toBe(201);
  invoiceIds.push(response.body.data.invoice.id as string);
  return response.body.data.invoice as { id: string; invoiceNumber: string; totalAmount: string; installments: Array<{ id: string; amount: string }> };
}

beforeAll(async () => {
  expect(process.env.DATABASE_URL ?? '').toContain('meridian_erp_e2e');
  const managerRole = await makeRole('MANAGER', ['finance.view', 'finance.invoice_manage', 'finance.payment_record', 'finance.refund_approve']);
  const branchBRole = await makeRole('BRANCH_B', ['finance.view', 'finance.invoice_manage', 'finance.payment_record', 'finance.refund_approve']);
  const counselorRole = await makeRole('COUNSELOR', ['finance.view', 'enrollment.create']);
  const studentRole = await makeRole('STUDENT', ['finance.view']);
  const a = await prisma.branch.create({ data: { code: `FSA${key}`, name: 'Cơ sở tài chính A', address: '1 Đường Kiểm Thử Tài Chính, TP.HCM', phone: '02837040001' } });
  const b = await prisma.branch.create({ data: { code: `FSB${key}`, name: 'Cơ sở tài chính B', address: '2 Đường Kiểm Thử Tài Chính, TP.HCM', phone: '02837040002' } });
  branchId = a.id; branchIds.push(a.id, b.id);
  const managerId = await makeUser('manager', managerRole, branchId); await makeUser('branch-b', branchBRole, b.id); await makeUser('counselor', counselorRole, branchId); const studentUserId = await makeUser('student', studentRole, branchId);
  managerToken = await login('manager'); branchBToken = await login('branch-b'); counselorToken = await login('counselor'); studentToken = await login('student');
  const course = await prisma.course.create({ data: { code: `FSC${key}`, name: 'Khóa kiểm thử tài chính', track: 'COMMUNICATION', levelFrom: 'A1', levelTo: 'A2', totalSessions: 24, tuitionFee: 5000001 } }); courseIds.push(course.id);
  const teacherUser = await prisma.user.create({ data: { email: emailFor('teacher'), fullName: `Giảng viên ${key}`, passwordHash: await bcrypt.hash(password, 10), branchId, userRoles: { create: [{ roleId: studentRole }] } } }); userIds.push(teacherUser.id);
  const teacher = await prisma.teacherProfile.create({ data: { userId: teacherUser.id, teacherCode: `FST${key}`, hourlyRate: 300000 } }); teacherIds.push(teacher.id);
  const student = await prisma.studentProfile.create({ data: { userId: studentUserId, studentCode: `FSS${key}`, parentEmail: 'phuhuynh.finance@example.invalid' } }); studentIds.push(student.id);
  const cls = await prisma.class.create({ data: { code: `FSCL${key}`, name: 'Lớp kiểm thử tài chính', branchId, courseId: course.id, mainTeacherId: teacher.id, maxStudents: 30, minStudents: 1, startDate: new Date(), endDate: new Date(Date.now() + 30 * 86400000), status: 'OPEN' } }); classIds.push(cls.id);
  const enrollment = await prisma.enrollment.create({ data: { studentId: student.id, classId: cls.id, tuitionBase: 5000001, discountAmount: 0, finalTuition: 5000001, sessionsBought: 24, status: 'ACTIVE' } }); enrollmentId = enrollment.id; enrollmentIds.push(enrollment.id);
  const clsB = await prisma.class.create({ data: { code: `FSCB${key}`, name: 'Lớp kiểm thử chi nhánh B', branchId: b.id, courseId: course.id, mainTeacherId: teacher.id, maxStudents: 30, minStudents: 1, startDate: new Date(), endDate: new Date(Date.now() + 30 * 86400000), status: 'OPEN' } }); classIds.push(clsB.id);
  const enrollmentB = await prisma.enrollment.create({ data: { studentId: student.id, classId: clsB.id, tuitionBase: 2000000, discountAmount: 0, finalTuition: 2000000, sessionsBought: 24, status: 'ACTIVE' } }); enrollmentBId = enrollmentB.id; enrollmentIds.push(enrollmentB.id);
  const clsC = await prisma.class.create({ data: { code: `FSCC${key}`, name: 'Lớp kiểm thử webhook', branchId, courseId: course.id, mainTeacherId: teacher.id, maxStudents: 30, minStudents: 1, startDate: new Date(), endDate: new Date(Date.now() + 30 * 86400000), status: 'OPEN' } }); classIds.push(clsC.id);
  const enrollmentC = await prisma.enrollment.create({ data: { studentId: student.id, classId: clsC.id, tuitionBase: 5000001, discountAmount: 0, finalTuition: 5000001, sessionsBought: 24, status: 'ACTIVE' } }); enrollmentCId = enrollmentC.id; enrollmentIds.push(enrollmentC.id);
});

afterAll(async () => {
  await prisma.auditLog.deleteMany({ where: { entityId: { in: [...invoiceIds, ...paymentIds, ...voucherIds] } } }).catch(() => undefined);
  await prisma.notification.deleteMany({ where: { userId: { in: userIds } } }).catch(() => undefined);
  await prisma.payment.deleteMany({ where: { id: { in: paymentIds } } });
  await prisma.invoiceInstallment.deleteMany({ where: { invoiceId: { in: invoiceIds } } });
  await prisma.invoice.deleteMany({ where: { id: { in: invoiceIds } } });
  await prisma.voucher.deleteMany({ where: { OR: [{ id: { in: voucherIds } }, { code: { in: voucherCodes } }] } });
  await prisma.enrollment.deleteMany({ where: { id: { in: enrollmentIds } } });
  await prisma.class.deleteMany({ where: { id: { in: classIds } } });
  await prisma.teacherProfile.deleteMany({ where: { id: { in: teacherIds } } });
  await prisma.studentProfile.deleteMany({ where: { id: { in: studentIds } } });
  await prisma.course.deleteMany({ where: { id: { in: courseIds } } });
  await prisma.refreshToken.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.userRole.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.updateMany({ where: { id: { in: userIds } }, data: { status: 'INACTIVE' } });
  await prisma.branch.deleteMany({ where: { id: { in: branchIds } } });
  await prisma.role.deleteMany({ where: { id: { in: roleIds } } });
});

describe('Phase 5 finance suite — voucher race, installment conservation, webhook idempotency', () => {
  it('voucher race: hai yêu cầu tranh 1 lượt cuối, đúng 1 thắng và usedCount = 1', async () => {
    const code = `FRACE-${key}`; voucherCodes.push(code);
    const created = await request(api).post('/api/vouchers').set(auth(managerToken)).send(makeVoucherBody(code, { branchId, courseId: courseIds[0], discountType: 'PERCENT', discountValue: 20, usageLimit: 1 }));
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    voucherIds.push(created.body.data.voucher.id as string);
    const attempt = () => request(api).post('/api/vouchers/redeem').set(auth(counselorToken)).send({ code, subtotal: 2000000, branchId, courseId: courseIds[0] });
    const [first, second] = await Promise.all([attempt(), attempt()]);
    expect([first.status, second.status].sort((a, b) => a - b)).toEqual([200, 409]);
    const loser = first.status === 409 ? first : second;
    expect(loser.body.error.code).toBe('VOUCHER_USAGE_LIMIT_REACHED');
    const winner = first.status === 200 ? first : second;
    expect(winner.body.data.discountAmount).toBe('400000');
    expect(winner.body.data.remainingUses).toBe(0);
    const stored = await prisma.voucher.findUniqueOrThrow({ where: { id: created.body.data.voucher.id }, select: { usedCount: true } });
    expect(stored.usedCount).toBe(1);
    const audits = await prisma.auditLog.findMany({ where: { entity: 'Voucher', entityId: created.body.data.voucher.id, action: 'VOUCHER_REDEEMED' } });
    expect(audits).toHaveLength(1);
  });

  it('chia đợt cộng đúng tổng VNĐ cho số lẻ và tái chia đợt giữ nguyên tổng', async () => {
    const invoice = await createInvoice(enrollmentId, 3, managerToken);
    expect(invoice.totalAmount).toBe('5000001');
    expect(invoice.installments).toHaveLength(3);
    expect(invoice.installments.reduce((sum, item) => sum + Number(item.amount), 0)).toBe(5000001);
    const repartition = await request(api).put(`/api/finance/invoices/${invoice.id}/installments`).set(auth(managerToken)).send({ installmentCount: 7, intervalDays: 14 });
    expect(repartition.status, JSON.stringify(repartition.body)).toBe(200);
    const parts = repartition.body.data.invoice.installments as Array<{ amount: string }>;
    expect(parts).toHaveLength(7);
    expect(parts.reduce((sum, item) => sum + Number(item.amount), 0)).toBe(5000001);
    const base = Math.floor(5000001 / 7);
    expect(Number(parts[parts.length - 1].amount)).toBe(base + (5000001 - base * 7));
    expect(parts.slice(0, -1).every((item) => Number(item.amount) === base)).toBe(true);
    const stored = await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id }, select: { totalAmount: true, installments: { select: { amount: true } } } });
    expect(stored.installments.reduce((sum, item) => sum + Number(item.amount), 0)).toBe(Number(stored.totalAmount));
  });

  it('webhook idempotency: replay cùng refCode không cộng tiền hai lần và chỉ ghi 1 audit settle', async () => {
    const invoice = await createInvoice(enrollmentCId, 2, managerToken);
    const qr = await request(api).post(`/api/finance/invoices/${invoice.id}/vietqr`).set(auth(studentToken)).send({});
    expect(qr.status, JSON.stringify(qr.body)).toBe(201);
    const payment = qr.body.data.payment as { id: string; refCode: string; amount: string };
    paymentIds.push(payment.id); paymentRefCodes.push(payment.refCode);
    expect(Number(payment.amount)).toBe(Number(invoice.installments[0].amount));
    const body = { refCode: payment.refCode, amount: Number(payment.amount), transactionId: `BANK-${key}` };
    const signature = createHmac('sha256', env.VIETQR_WEBHOOK_SECRET ?? 'missing').update(JSON.stringify(body)).digest('hex');
    const wrongBody = { ...body, amount: 1 };
    const wrongSignature = createHmac('sha256', env.VIETQR_WEBHOOK_SECRET ?? 'missing').update(JSON.stringify(wrongBody)).digest('hex');
    expect((await request(api).post('/api/finance/webhooks/vietqr').set('x-vietqr-signature', wrongSignature).send(wrongBody)).status).toBe(409);
    const settled = await request(api).post('/api/finance/webhooks/vietqr').set('x-vietqr-signature', signature).send(body);
    expect(settled.status, JSON.stringify(settled.body)).toBe(200);
    expect(settled.body.data.duplicate).toBe(false);
    const replay = await request(api).post('/api/finance/webhooks/vietqr').set('x-vietqr-signature', signature).send(body);
    expect(replay.status, JSON.stringify(replay.body)).toBe(200);
    expect(replay.body.data.duplicate).toBe(true);
    const [concurrentA, concurrentB] = await Promise.all([
      request(api).post('/api/finance/webhooks/vietqr').set('x-vietqr-signature', signature).send(body),
      request(api).post('/api/finance/webhooks/vietqr').set('x-vietqr-signature', signature).send(body),
    ]);
    expect([concurrentA.status, concurrentB.status].every((status) => status === 200 || status === 409)).toBe(true);
    const invoiceAfter = await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id }, select: { paidAmount: true, status: true, installments: { orderBy: { installmentNo: 'asc' }, select: { paidAmount: true, status: true } } } });
    expect(invoiceAfter.paidAmount.toString()).toBe(payment.amount);
    expect(invoiceAfter.status).toBe('PARTIAL');
    expect(invoiceAfter.installments[0].paidAmount.toString()).toBe(payment.amount);
    expect(invoiceAfter.installments[0].status).toBe('PAID');
    const paymentAfter = await prisma.payment.findUniqueOrThrow({ where: { id: payment.id }, select: { status: true, paidAt: true } });
    expect(paymentAfter.status).toBe('PAID'); expect(paymentAfter.paidAt).not.toBeNull();
    const audits = await prisma.auditLog.findMany({ where: { entity: 'Payment', entityId: payment.id, action: 'VIETQR_WEBHOOK_SETTLED' } });
    expect(audits).toHaveLength(1);
  });

  it('RBAC và IDOR: chặn xuất hóa đơn/công nợ chi nhánh khác và thao tác thiếu quyền', async () => {
    const foreignInvoice = await createInvoice(enrollmentBId, 1, branchBToken);
    expect((await request(api).get('/api/finance/invoices').set(auth(managerToken))).status).toBe(200);
    expect((await request(api).get(`/api/finance/invoices/${foreignInvoice.id}`).set(auth(managerToken))).status).toBe(403);
    expect((await request(api).post('/api/finance/invoices').set(auth(managerToken)).send({ enrollmentId: enrollmentBId })).status).toBe(403);
    expect((await request(api).post('/api/finance/expenses').set(auth(studentToken)).send({ branchId, category: 'OTHER', title: 'Thử quyền chi', amount: 1000, expenseDate: new Date().toISOString() })).status).toBe(403);
    expect((await request(api).get('/api/finance/invoices')).status).toBe(401);
    expect((await request(api).get('/api/finance/invoices?limit=abc').set(auth(managerToken))).status).toBe(400);
  });
});
