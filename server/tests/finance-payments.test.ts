import bcrypt from 'bcrypt';
import request from 'supertest';
import { createHmac, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';
import { env } from '../src/config/env';

const api = createApp(); const key = randomUUID().slice(0, 8).toUpperCase(); const password = 'PaymentTest!2026';
const roleIds: string[] = []; const userIds: string[] = []; const branchIds: string[] = []; const courseIds: string[] = []; const teacherIds: string[] = []; const studentIds: string[] = []; const classIds: string[] = []; const enrollmentIds: string[] = []; const invoiceIds: string[] = []; const paymentIds: string[] = []; const refundIds: string[] = [];
let branchId = ''; let studentUserId = ''; let invoiceId = ''; let token = ''; let studentToken = ''; let testUserRole = '';
const email = (s: string) => `${s}.${key.toLowerCase()}@example.invalid`; const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
async function role(code: string, codes: string[]) { const permissions = await prisma.permission.findMany({ where: { code: { in: codes } }, select: { id: true } }); expect(permissions).toHaveLength(codes.length); const row = await prisma.role.create({ data: { code: `PAY_${key}_${code}`, name: `Kiểm thử thanh toán ${code}`, rolePermissions: { create: permissions.map(p => ({ permissionId: p.id })) } } }); roleIds.push(row.id); return row.id; }
async function user(prefix: string, roleId: string) { const row = await prisma.user.create({ data: { email: email(prefix), fullName: `Tài khoản ${prefix} ${key}`, passwordHash: await bcrypt.hash(password, 10), branchId, userRoles: { create: [{ roleId }] } } }); userIds.push(row.id); return row.id; }
async function login(prefix: string) { const r = await request(api).post('/api/auth/login').set('X-Forwarded-For', `10.${Math.floor(Math.random()*200)+1}.${Math.floor(Math.random()*200)+1}.${Math.floor(Math.random()*200)+1}`).send({ email: email(prefix), password }); expect(r.status).toBe(200); return r.body.data.accessToken as string; }

beforeAll(async () => {
  expect(process.env.DATABASE_URL ?? '').toContain('meridian_erp_e2e');
  const managerRole = await role('MANAGER', ['finance.view', 'finance.payment_record', 'finance.refund_approve']);
  testUserRole = await role('STUDENT', ['finance.view']);
  const branch = await prisma.branch.create({ data: { code: `PAY-${key}`, name: 'Cơ sở đối soát', address: '1 Đường Thanh Toán, TP.HCM', phone: '02837000001' } }); branchId = branch.id; branchIds.push(branch.id);
  const managerId = await user('manager', managerRole); studentUserId = await user('student', testUserRole);
  token = await login('manager'); studentToken = await login('student');
  const student = await prisma.studentProfile.create({ data: { userId: studentUserId, studentCode: `PS${key}` } }); studentIds.push(student.id);
  const course = await prisma.course.create({ data: { code: `PC${key}`, name: 'Khóa đối soát', track: 'COMMUNICATION', levelFrom: 'A1', levelTo: 'A2', totalSessions: 10, tuitionFee: 1000000 } }); courseIds.push(course.id);
  const teacherUser = await prisma.user.create({ data: { email: email('teacher'), fullName: `Giảng viên ${key}`, passwordHash: await bcrypt.hash(password, 10), branchId, userRoles: { create: [{ roleId: testUserRole }] } } }); userIds.push(teacherUser.id);
  const teacher = await prisma.teacherProfile.create({ data: { userId: teacherUser.id, teacherCode: `PT${key}`, hourlyRate: 200000 } }); teacherIds.push(teacher.id);
  const cls = await prisma.class.create({ data: { code: `PCL-${key}`, name: 'Lớp đối soát', branchId, courseId: course.id, mainTeacherId: teacher.id, maxStudents: 10, minStudents: 1, startDate: new Date(), endDate: new Date(Date.now() + 10*86400000), status: 'OPEN' } }); classIds.push(cls.id);
  const enrollment = await prisma.enrollment.create({ data: { studentId: student.id, classId: cls.id, tuitionBase: 1000000, finalTuition: 1000000, sessionsBought: 10 } }); enrollmentIds.push(enrollment.id);
  const invoice = await prisma.invoice.create({ data: { invoiceNumber: `PI-${key}`, branchId, enrollmentId: enrollment.id, subtotal: 1000000, totalAmount: 1000000, dueDate: new Date(Date.now()-86400000), status: 'UNPAID', installments: { create: [{ installmentNo: 1, amount: 1000000, dueDate: new Date(Date.now()-86400000) }] } } }); invoiceId = invoice.id; invoiceIds.push(invoice.id);
});

afterAll(async () => {
  await prisma.auditLog.deleteMany({ where: { entity: { in: ['Payment', 'RefundRequest'] }, entityId: { in: [...paymentIds, ...refundIds] } } }).catch(() => undefined);
  await prisma.refundRequest.deleteMany({ where: { id: { in: refundIds } } });
  await prisma.payment.deleteMany({ where: { id: { in: paymentIds } } });
  await prisma.invoiceInstallment.deleteMany({ where: { invoiceId: { in: invoiceIds } } }); await prisma.invoice.deleteMany({ where: { id: { in: invoiceIds } } });
  await prisma.enrollment.deleteMany({ where: { id: { in: enrollmentIds } } }); await prisma.class.deleteMany({ where: { id: { in: classIds } } }); await prisma.teacherProfile.deleteMany({ where: { id: { in: teacherIds } } }); await prisma.studentProfile.deleteMany({ where: { id: { in: studentIds } } }); await prisma.course.deleteMany({ where: { id: { in: courseIds } } });
  await prisma.refreshToken.deleteMany({ where: { userId: { in: userIds } } }); await prisma.userRole.deleteMany({ where: { userId: { in: userIds } } }); await prisma.user.updateMany({ where: { id: { in: userIds } }, data: { status: 'INACTIVE' } }); await prisma.branch.deleteMany({ where: { id: { in: branchIds } } }); await prisma.role.deleteMany({ where: { id: { in: roleIds } } });
});

describe('Lát 5.2 — VietQR, đối soát, công nợ và hoàn tiền', () => {
  it('tạo QR, đối soát idempotent, cập nhật đợt/hóa đơn, chặn chữ ký giả và duyệt hoàn tiền', async () => {
    const qr = await request(api).post(`/api/finance/invoices/${invoiceId}/vietqr`).set(auth(studentToken)).send({});
    expect(qr.status, JSON.stringify(qr.body)).toBe(201);
    const payment = qr.body.data.payment as { id: string; refCode: string; amount: string; status: string; expiresAt: string };
    paymentIds.push(payment.id); expect(payment.status).toBe('PENDING'); expect(Number(payment.amount)).toBe(1000000); expect(payment.expiresAt).toBeTruthy(); expect(qr.body.data.qrPayload).toContain(payment.refCode);
    const overdueBefore = await request(api).get('/api/finance/debts/overdue').set(auth(token)); expect(overdueBefore.status).toBe(200); expect(overdueBefore.body.data.rows.some((row: { id: string }) => row.id === invoiceId)).toBe(true);
    const body = { refCode: payment.refCode, amount: 1000000, transactionId: `BANK-${key}` };
    const signature = createHmac('sha256', env.VIETQR_WEBHOOK_SECRET ?? 'missing').update(JSON.stringify(body)).digest('hex');
    expect((await request(api).post('/api/finance/webhooks/vietqr').set('x-vietqr-signature', '0'.repeat(64)).send(body)).status).toBe(401);
    const settled = await request(api).post('/api/finance/webhooks/vietqr').set('x-vietqr-signature', signature).send(body);
    expect(settled.status, JSON.stringify(settled.body)).toBe(200); expect(settled.body.data.duplicate).toBe(false); expect(settled.body.data.invoiceStatus).toBe('PAID');
    const duplicate = await request(api).post('/api/finance/webhooks/vietqr').set('x-vietqr-signature', signature).send(body);
    expect(duplicate.status).toBe(200); expect(duplicate.body.data.duplicate).toBe(true);
    const newInvoice = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId }, select: { dueDate: true } });
    const invoice = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId }, select: { status: true, paidAmount: true, installments: { select: { status: true, paidAmount: true } } } });
    expect(invoice.status).toBe('PAID'); expect(invoice.paidAmount.toString()).toBe('1000000'); expect(invoice.installments[0].status).toBe('PAID');
    const refund = await request(api).post(`/api/finance/invoices/${invoiceId}/refunds`).set(auth(studentToken)).send({ reason: 'Học viên xin hoàn học phí theo chính sách' });
    expect(refund.status, JSON.stringify(refund.body)).toBe(201); refundIds.push(refund.body.data.refund.id);
    expect((await request(api).get('/api/finance/refunds').set(auth(token))).body.data.rows).toHaveLength(1);
    const approved = await request(api).post(`/api/finance/refunds/${refund.body.data.refund.id}/approve`).set(auth(token)).send({ note: 'Đã kiểm tra giao dịch ngân hàng' });
    expect(approved.status).toBe(200); expect(approved.body.data.refund.status).toBe('APPROVED');
    const after = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId }, select: { status: true, paidAmount: true } }); expect(after.status).toBe('REFUNDED'); expect(after.paidAmount.toString()).toBe('0');
    expect((await request(api).post(`/api/finance/invoices/${invoiceId}/vietqr`).set(auth(token)).send({ installmentId: randomUUID() })).status).toBe(409);
  });
});
