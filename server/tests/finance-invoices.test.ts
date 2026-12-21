import bcrypt from 'bcrypt';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';
import { env } from '../src/config/env';
import { closeFinanceBrowser } from '../src/modules/finance/finance.service';

const api = createApp();
const key = randomUUID().slice(0, 8).toUpperCase();
const password = 'FinanceTest!2026';
const roleIds: string[] = [];
const userIds: string[] = [];
const branchIds: string[] = [];
const courseIds: string[] = [];
const teacherIds: string[] = [];
const studentIds: string[] = [];
const classIds: string[] = [];
const enrollmentIds: string[] = [];
const invoiceIds: string[] = [];
let branchA = '';
let branchB = '';
let enrollmentA = '';
let managerToken = '';
let managerBToken = '';
let viewerToken = '';
let studentToken = '';
let studentAUserId = '';
const emailFor = (prefix: string) => `${prefix}.${key.toLowerCase()}@example.invalid`;
async function makeRole(code: string, permissions: string[]) {
  const found = await prisma.permission.findMany({ where: { code: { in: permissions } }, select: { id: true } });
  expect(found).toHaveLength(permissions.length);
  const row = await prisma.role.create({ data: { code: `FIN_${key}_${code}`, name: `Kiểm thử tài chính ${code}`, rolePermissions: { create: found.map((p) => ({ permissionId: p.id })) } } });
  roleIds.push(row.id);
  return row.id;
}
async function makeUser(prefix: string, roleId: string, branchId: string | null) {
  const row = await prisma.user.create({ data: { email: emailFor(prefix), fullName: `Tài khoản tài chính ${prefix} ${key}`, passwordHash: await bcrypt.hash(password, 10), branchId, userRoles: { create: [{ roleId }] } } });
  userIds.push(row.id);
  return row.id;
}
async function login(prefix: string) {
  const response = await request(api).post('/api/auth/login').set('X-Forwarded-For', `10.${Math.floor(Math.random() * 200) + 1}.${Math.floor(Math.random() * 200) + 1}.${Math.floor(Math.random() * 200) + 1}`).send({ email: emailFor(prefix), password });
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  return response.body.data.accessToken as string;
}
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

beforeAll(async () => {
  expect(process.env.DATABASE_URL ?? '').toContain('meridian_erp_e2e');
  const managerRole = await makeRole('MANAGER', ['finance.view', 'finance.invoice_manage']);
  const viewerRole = await makeRole('VIEWER', ['finance.view']);
  const a = await prisma.branch.create({ data: { code: `FA${key}`, name: 'Cơ sở tài chính A', address: '10 Đường Học Phí, TP.HCM', phone: '02837000001' } });
  const b = await prisma.branch.create({ data: { code: `FB${key}`, name: 'Cơ sở tài chính B', address: '20 Đường Học Phí, TP.HCM', phone: '02837000002' } });
  branchA = a.id; branchB = b.id; branchIds.push(a.id, b.id);
  const course = await prisma.course.create({ data: { code: `FC${key}`, name: 'Khóa học phí kiểm thử', track: 'COMMUNICATION', levelFrom: 'A1', levelTo: 'A2', totalSessions: 24, tuitionFee: 5000000 } });
  courseIds.push(course.id);
  const teacherUserId = await makeUser('teacher', managerRole, branchA);
  const teacher = await prisma.teacherProfile.create({ data: { userId: teacherUserId, teacherCode: `FT${key}`, hourlyRate: 300000 } });
  teacherIds.push(teacher.id);
  await makeUser('manager-a', managerRole, branchA);
  await makeUser('manager-b', managerRole, branchB);
  await makeUser('viewer-a', viewerRole, branchA);
  studentAUserId = await makeUser('student-a', viewerRole, branchA);
  const student = await prisma.studentProfile.create({ data: { userId: studentAUserId, studentCode: `FS${key}`, parentEmail: 'phuhuynh@example.invalid' } });
  studentIds.push(student.id);
  const cls = await prisma.class.create({ data: { code: `FCL-${key}`, name: 'Lớp kiểm thử học phí', branchId: branchA, courseId: course.id, mainTeacherId: teacher.id, maxStudents: 20, minStudents: 1, startDate: new Date(), endDate: new Date(Date.now() + 30 * 86400000), status: 'OPEN' } });
  classIds.push(cls.id);
  const enrollment = await prisma.enrollment.create({ data: { studentId: student.id, classId: cls.id, tuitionBase: 5000000, discountAmount: 500000, finalTuition: 4500000, sessionsBought: 24, status: 'ACTIVE' } });
  enrollmentA = enrollment.id; enrollmentIds.push(enrollment.id);
  managerToken = await login('manager-a');
  managerBToken = await login('manager-b');
  viewerToken = await login('viewer-a');
  studentToken = await login('student-a');
});

afterAll(async () => {
  await closeFinanceBrowser();
  await prisma.auditLog.deleteMany({ where: { entity: 'Invoice', entityId: { in: invoiceIds } } }).catch(() => undefined);
  await prisma.invoiceInstallment.deleteMany({ where: { invoiceId: { in: invoiceIds } } });
  await prisma.payment.deleteMany({ where: { invoiceId: { in: invoiceIds } } });
  await prisma.invoice.deleteMany({ where: { id: { in: invoiceIds } } });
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

describe('Lát 5.1 — học phí, chia đợt trả góp, hóa đơn PDF và email biên lai', () => {
  it('lập hóa đơn chia đợt cộng đúng tổng, xuất PDF %PDF và gửi email có AuditLog', async () => {
    const created = await request(api).post('/api/finance/invoices').set(auth(managerToken)).send({ enrollmentId: enrollmentA, installmentCount: 3, intervalDays: 30, note: 'Học phí khóa giao tiếp' });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const invoice = created.body.data.invoice as { id: string; invoiceNumber: string; totalAmount: string; installments: Array<{ installmentNo: number; amount: string }> };
    invoiceIds.push(invoice.id);
    expect(invoice.totalAmount).toBe('4500000');
    expect(invoice.installments).toHaveLength(3);
    expect(invoice.installments.reduce((sum, item) => sum + Number(item.amount), 0)).toBe(4500000);
    expect(new Set(invoice.installments.map((item) => item.amount)).size).toBe(1);
    const duplicate = await request(api).post('/api/finance/invoices').set(auth(managerToken)).send({ enrollmentId: enrollmentA });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('INVOICE_EXISTS');

    const repartition = await request(api).put(`/api/finance/invoices/${invoice.id}/installments`).set(auth(managerToken)).send({ installmentCount: 7, intervalDays: 14 });
    expect(repartition.status).toBe(200);
    const parts = repartition.body.data.invoice.installments as Array<{ amount: string }>;
    expect(parts).toHaveLength(7);
    expect(parts.reduce((sum, item) => sum + Number(item.amount), 0)).toBe(4500000);

    // 4.500.000 / 7 = 642.857 dư 1 -> đợt cuối nhận phần dư.
    const last = Number(parts[parts.length - 1].amount);
    expect(last).toBe(Math.floor(4500000 / 7) + (4500000 - Math.floor(4500000 / 7) * 7));
    expect(parts.slice(0, -1).every((item) => Number(item.amount) === Math.floor(4500000 / 7))).toBe(true);

    const pdfResponse = await request(api).get(`/api/finance/invoices/${invoice.id}/pdf`).set(auth(managerToken)).buffer().parse((res, callback) => { const chunks: Buffer[] = []; res.on('data', (chunk) => chunks.push(chunk as Buffer)); res.on('end', () => callback(null, Buffer.concat(chunks))); });
    expect(pdfResponse.status).toBe(200);
    expect(pdfResponse.headers['content-type']).toContain('application/pdf');
    const bytes = pdfResponse.body as Buffer;
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
    expect(bytes.length).toBeGreaterThan(1000);
    const stored = await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id }, select: { pdfPath: true } });
    expect(stored.pdfPath).toBeTruthy();
    const uploadRoot = path.resolve(env.uploadDir);
    const storedFile = path.resolve(uploadRoot, stored.pdfPath!);
    expect(storedFile.startsWith(path.resolve(uploadRoot, 'invoices') + path.sep)).toBe(true);
    expect((await fs.readFile(storedFile)).subarray(0, 5).toString()).toBe('%PDF-');

    const emailResult = await request(api).post(`/api/finance/invoices/${invoice.id}/email`).set(auth(managerToken)).send({});
    expect(emailResult.status).toBe(200);
    expect(emailResult.body.data.to).toBe('phuhuynh@example.invalid');
    expect(emailResult.body.data.pdfAvailable).toBe(true);
    expect(typeof emailResult.body.data.sent).toBe('boolean');
    const audit = await prisma.auditLog.findFirst({ where: { entity: 'Invoice', entityId: invoice.id, action: 'INVOICE_EMAIL_SENT' } });
    expect(audit).not.toBeNull();
    expect(JSON.stringify(audit?.afterJson)).toContain('phuhuynh@example.invalid');

    // Chủ sở hữu xem hóa đơn của chính mình và tải được PDF; người chi nhánh khác bị 403.
    const ownList = await request(api).get('/api/finance/invoices').set(auth(studentToken));
    expect(ownList.status).toBe(200);
    expect(ownList.body.data.rows.map((row: { id: string }) => row.id)).toEqual([invoice.id]);
    expect((await request(api).get(`/api/finance/invoices/${invoice.id}`).set(auth(managerBToken))).status).toBe(403);
    expect((await request(api).get(`/api/finance/invoices/${invoice.id}/pdf`).set(auth(managerBToken))).status).toBe(403);
    expect((await request(api).post('/api/finance/invoices').set(auth(viewerToken)).send({ enrollmentId: enrollmentA })).status).toBe(403);
    expect((await request(api).post('/api/finance/invoices').set(auth(managerToken)).send({ enrollmentId: 'not-uuid' })).status).toBe(400);
    // Học viên không được gửi email hóa đơn hay lập hóa đơn
    expect((await request(api).post(`/api/finance/invoices/${invoice.id}/email`).set(auth(studentToken)).send({})).status).toBe(403);
    // Không có token bị chặn 401
    expect((await request(api).get('/api/finance/invoices')).status).toBe(401);
  });
});
