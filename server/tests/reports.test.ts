import bcrypt from 'bcrypt';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';
import { closeReportBrowser } from '../src/modules/reports/reports.service';
const api = createApp(); const key = randomUUID().slice(0, 8).toUpperCase(); const password = 'ReportTest!2026';
const roleIds: string[] = []; const userIds: string[] = []; const branchIds: string[] = []; const courseIds: string[] = []; const teacherIds: string[] = []; const studentIds: string[] = []; const classIds: string[] = []; const enrollmentIds: string[] = []; const invoiceIds: string[] = []; const paymentIds: string[] = []; const payrollIds: string[] = []; const leadIds: string[] = [];
let branchA = ''; let branchB = ''; let month = ''; let managerToken = ''; let branchBToken = ''; let counselorToken = ''; let accountantToken = ''; let teacherToken = ''; let studentToken = ''; let managerUserId = ''; let teacherUserId = ''; let studentUserId = '';
const email = (p: string) => `${p}.${key.toLowerCase()}@example.invalid`; const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
async function role(label: string, permissions: string[]) { const ps = await prisma.permission.findMany({ where: { code: { in: permissions } }, select: { id: true } }); expect(ps).toHaveLength(permissions.length); const row = await prisma.role.create({ data: { code: `REP_${key}_${label}`, name: `Kiểm thử báo cáo ${label}`, rolePermissions: { create: ps.map((p) => ({ permissionId: p.id })) } } }); roleIds.push(row.id); return row.id; }
async function user(prefix: string, roleId: string, branchId: string | null) { const row = await prisma.user.create({ data: { email: email(prefix), fullName: `Nhân sự ${prefix} ${key}`, passwordHash: await bcrypt.hash(password, 10), branchId, userRoles: { create: [{ roleId }] } } }); userIds.push(row.id); return row.id; }
async function login(prefix: string) { const r = await request(api).post('/api/auth/login').set('X-Forwarded-For', `10.${Math.floor(Math.random()*200)+1}.${Math.floor(Math.random()*200)+1}.${Math.floor(Math.random()*200)+1}`).send({ email: email(prefix), password }); expect(r.status).toBe(200); return r.body.data.accessToken as string; }
const binaryParser = (res: request.Response, callback: (err: Error | null, body: unknown) => void) => { const chunks: Buffer[] = []; res.on('data', (chunk) => chunks.push(chunk as Buffer)); res.on('end', () => callback(null, Buffer.concat(chunks))); };

beforeAll(async () => {
  expect(process.env.DATABASE_URL ?? '').toContain('meridian_erp_e2e');
  const managerRole = await role('ADMIN', ['system.manage', 'finance.view', 'finance.export', 'payroll.manage', 'payroll.approve', 'class.view', 'lms.view', 'lms.grade']);
  const branchRole = await role('BRANCH', ['branch.view', 'class.manage', 'enrollment.approve', 'finance.view', 'finance.pnl_view', 'finance.export', 'lms.view', 'lms.grade', 'payroll.manage', 'payroll.approve']);
  const counselorRole = await role('COUNSELOR', ['crm.view']); const accountantRole = await role('ACCOUNTANT', ['finance.view', 'finance.pnl_view', 'finance.export', 'payroll.manage', 'payroll.approve', 'class.view', 'lms.view']); const teacherRole = await role('TEACHER', ['lms.view', 'lms.grade', 'payroll.view_own']); const studentRole = await role('STUDENT', ['enrollment.view', 'finance.view', 'lms.view']);
  const a = await prisma.branch.create({ data: { code: `RA${key}`, name: 'Cơ sở báo cáo A', address: '1 Đường Báo Cáo, TP.HCM', phone: '02837030001' } }); const b = await prisma.branch.create({ data: { code: `RB${key}`, name: 'Cơ sở báo cáo B', address: '2 Đường Báo Cáo, TP.HCM', phone: '02837030002' } }); branchA = a.id; branchB = b.id; branchIds.push(a.id, b.id);
  managerUserId = await user('manager', managerRole, null); await user('branch-b', branchRole, branchB); await user('counselor', counselorRole, branchA); await user('accountant', accountantRole, branchA); teacherUserId = await user('teacher', teacherRole, branchA); studentUserId = await user('student', studentRole, branchA);
  const course = await prisma.course.create({ data: { code: `RC${key}`, name: 'Khóa báo cáo', track: 'COMMUNICATION', levelFrom: 'A1', levelTo: 'A2', totalSessions: 10, tuitionFee: 1000000 } }); courseIds.push(course.id);
  const teacher = await prisma.teacherProfile.create({ data: { userId: teacherUserId, teacherCode: `RT${key}`, hourlyRate: 300000 } }); teacherIds.push(teacher.id);
  const profile = await prisma.studentProfile.create({ data: { userId: studentUserId, studentCode: `RS${key}` } }); studentIds.push(profile.id);
  const now = new Date(); const cls = await prisma.class.create({ data: { code: `RCL${key}`, name: 'Lớp báo cáo', branchId: branchA, courseId: course.id, mainTeacherId: teacher.id, maxStudents: 20, minStudents: 1, startDate: now, endDate: new Date(now.getTime() + 30*86400000), status: 'OPEN' } }); classIds.push(cls.id);
  const enrollment = await prisma.enrollment.create({ data: { studentId: profile.id, classId: cls.id, tuitionBase: 1000000, finalTuition: 1000000, sessionsBought: 10 } }); enrollmentIds.push(enrollment.id);
  const invoice = await prisma.invoice.create({ data: { invoiceNumber: `RI-${key}`, branchId: branchA, enrollmentId: enrollment.id, subtotal: 1000000, totalAmount: 1000000, paidAmount: 400000, status: 'PARTIAL', dueDate: new Date(Date.now() - 86400000) } }); invoiceIds.push(invoice.id);
  const payment = await prisma.payment.create({ data: { invoiceId: invoice.id, refCode: `RP-${key}`, method: 'BANK_TRANSFER', amount: 400000, status: 'PAID', paidAt: now } }); paymentIds.push(payment.id);
  const payroll = await prisma.payroll.create({ data: { branchId: branchA, teacherId: teacher.id, monthKey: `${now.getUTCFullYear()}-${String(now.getUTCMonth()+1).padStart(2,'0')}`, totalHours: 2, baseSalary: 600000, netPay: 600000, status: 'APPROVED' } }); payrollIds.push(payroll.id);
  const lead = await prisma.lead.create({ data: { fullName: `Lead báo cáo ${key}`, phone: `097${randomUUID().replace(/-/g,'').slice(0,7)}`, branchId: branchA, counselorId: userIds[2], status: 'TESTED', convertedAt: now } }); leadIds.push(lead.id);
  await prisma.grade.create({ data: { enrollmentId: enrollment.id, assessment: 'Kỳ 1:LISTENING', skill: 'LISTENING', score: 8, weight: 25 } });
  month = `${now.getUTCFullYear()}-${String(now.getUTCMonth()+1).padStart(2,'0')}`;
  managerToken = await login('manager'); branchBToken = await login('branch-b'); counselorToken = await login('counselor'); accountantToken = await login('accountant'); teacherToken = await login('teacher'); studentToken = await login('student');
});

afterAll(async () => {
  await closeReportBrowser();
  await prisma.auditLog.deleteMany({ where: { entity: 'Report', action: 'REPORT_EXPORTED', createdAt: { gte: new Date(Date.now() - 5 * 60 * 1000) } } }).catch(() => undefined);
  await prisma.grade.deleteMany({ where: { enrollmentId: { in: enrollmentIds } } }); await prisma.payroll.deleteMany({ where: { id: { in: payrollIds } } }); await prisma.lead.deleteMany({ where: { id: { in: leadIds } } }); await prisma.payment.deleteMany({ where: { id: { in: paymentIds } } }); await prisma.invoice.deleteMany({ where: { id: { in: invoiceIds } } }); await prisma.enrollment.deleteMany({ where: { id: { in: enrollmentIds } } }); await prisma.class.deleteMany({ where: { id: { in: classIds } } }); await prisma.teacherProfile.deleteMany({ where: { id: { in: teacherIds } } }); await prisma.studentProfile.deleteMany({ where: { id: { in: studentIds } } }); await prisma.course.deleteMany({ where: { id: { in: courseIds } } }); await prisma.refreshToken.deleteMany({ where: { userId: { in: userIds } } }); await prisma.userRole.deleteMany({ where: { userId: { in: userIds } } }); await prisma.user.updateMany({ where: { id: { in: userIds } }, data: { status: 'INACTIVE' } }); await prisma.branch.deleteMany({ where: { id: { in: branchIds } } }); await prisma.role.deleteMany({ where: { id: { in: roleIds } } });
});

describe('Lát 5.6 — 6 dashboard KPI theo vai trò và xuất Excel/PDF', () => {
  it('trả dashboard đúng phạm vi vai trò, chặn truy cập chéo và xuất báo cáo kèm AuditLog', async () => {
    const admin = await request(api).get(`/api/reports/dashboard?perspective=SUPER_ADMIN&branchId=${branchA}&month=${month}`).set(auth(managerToken)); expect(admin.status, JSON.stringify(admin.body)).toBe(200); expect(admin.body.data.perspective).toBe('SUPER_ADMIN'); expect(admin.body.data.kpis.some((k: { key: string }) => k.key === 'revenue')).toBe(true);
    const counselor = await request(api).get(`/api/reports/dashboard?perspective=COUNSELOR&month=${month}`).set(auth(counselorToken)); expect(counselor.status, JSON.stringify(counselor.body)).toBe(200); expect(counselor.body.data.kpis.some((k: { key: string }) => k.key === 'leads')).toBe(true);
    const accountant = await request(api).get(`/api/reports/dashboard?perspective=ACCOUNTANT&month=${month}`).set(auth(accountantToken)); expect(accountant.status).toBe(200);
    const teacher = await request(api).get(`/api/reports/dashboard?perspective=TEACHER&month=${month}`).set(auth(teacherToken)); expect(teacher.status).toBe(200);
    const student = await request(api).get(`/api/reports/dashboard?perspective=STUDENT&month=${month}`).set(auth(studentToken)); expect(student.status).toBe(200);
    expect((await request(api).get(`/api/reports/dashboard?perspective=SUPER_ADMIN&month=${month}`).set(auth(branchBToken))).status).toBe(403);
    expect((await request(api).get(`/api/reports/dashboard?perspective=SUPER_ADMIN&branchId=${branchA}&month=${month}`).set(auth(branchBToken))).status).toBe(403);
    expect((await request(api).get(`/api/reports/dashboard?perspective=ACCOUNTANT&month=${month}`).set(auth(studentToken))).status).toBe(403);
    expect((await request(api).get(`/api/reports/dashboard?perspective=SUPER_ADMIN&branchId=${branchA}&month=${month}`).set(auth(accountantToken))).status).toBe(403);
    expect((await request(api).get(`/api/reports/dashboard?month=${month}`).set(auth(studentToken))).body.data.perspective).toBe('STUDENT');
    const xlsx = await request(api).get(`/api/reports/classes/export?format=xlsx&branchId=${branchA}`).set(auth(managerToken)).buffer().parse(binaryParser); expect(xlsx.status, JSON.stringify(xlsx.body)).toBe(200); expect(xlsx.headers['content-type']).toContain('application/vnd.openxmlformats'); expect(Buffer.from(xlsx.body as Uint8Array).subarray(0, 2).toString()).toBe('PK');
    const pdf = await request(api).get(`/api/reports/debts/export?format=pdf&branchId=${branchA}`).set(auth(managerToken)).buffer().parse(binaryParser); expect(pdf.status, JSON.stringify(pdf.body)).toBe(200); expect(pdf.headers['content-type']).toContain('application/pdf'); expect(Buffer.from(pdf.body as Uint8Array).subarray(0, 5).toString()).toBe('%PDF-');
    const revenue = await request(api).get(`/api/reports/revenue/export?format=xlsx&branchId=${branchA}`).set(auth(accountantToken)).buffer().parse(binaryParser); expect(revenue.status).toBe(200);
    expect((await request(api).get('/api/reports/classes/export?format=xlsx').set(auth(studentToken))).status).toBe(403);
    const audit = await prisma.auditLog.findFirst({ where: { actorId: managerUserId, action: 'REPORT_EXPORTED', entity: 'Report' }, orderBy: { createdAt: 'desc' } }); expect(audit).not.toBeNull();
  });
});
