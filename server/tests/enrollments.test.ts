import bcrypt from 'bcrypt';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';

const api = createApp();
const suffix = randomUUID().slice(0, 7).toUpperCase();
const password = 'TestPassword!2026';
const testIp = `10.${Math.floor(Math.random() * 250) + 1}.${Math.floor(Math.random() * 250) + 1}.${Math.floor(Math.random() * 250) + 1}`;
const START_DATE = '2034-03-06';
const OTHER_START_DATE = '2034-03-13';
function weekdayOf(ymd: string): number {
  const day = new Date(`${ymd}T00:00:00Z`).getUTCDay();
  return day === 0 ? 7 : day;
}
const START_WEEKDAY = weekdayOf(START_DATE);
const OTHER_WEEKDAY = (START_WEEKDAY % 7) + 1;
function http() {
  return {
    get: (url: string) => request(api).get(url).set('X-Forwarded-For', testIp),
    post: (url: string) => request(api).post(url).set('X-Forwarded-For', testIp),
    put: (url: string) => request(api).put(url).set('X-Forwarded-For', testIp),
  };
}
async function login(email: string): Promise<string> {
  const response = await http().post('/api/auth/login').send({ email, password });
  if (response.status !== 200 || !response.body.data?.accessToken) throw new Error(`Không đăng nhập được ${email}: HTTP ${response.status}`);
  return response.body.data.accessToken as string;
}
const createdUserIds: string[] = [];
const createdRoleIds: string[] = [];
const createdBranchIds: string[] = [];
const createdCourseIds: string[] = [];
const createdClassIds: string[] = [];
const createdStudentIds: string[] = [];
const createdLeadIds: string[] = [];
const createdVoucherIds: string[] = [];
const createdEnrollmentIds: string[] = [];
const createdRequestIds: string[] = [];
const createdInvoiceIds: string[] = [];
const createdTeacherIds: string[] = [];
const createdRoomIds: string[] = [];
async function makeRole(code: string, permissions: string[]): Promise<string> {
  const rows = await prisma.permission.findMany({ where: { code: { in: permissions } }, select: { id: true, code: true } });
  if (rows.length !== permissions.length) throw new Error(`Thiếu permission: ${permissions.join(', ')}`);
  const role = await prisma.role.create({ data: { code, name: `Kiểm thử ${code}`, rolePermissions: { create: rows.map((row) => ({ permissionId: row.id })) } } });
  createdRoleIds.push(role.id);
  return role.id;
}
async function makeUser(email: string, roleId: string, branchId: string | null, phone: string | null = null): Promise<string> {
  const row = await prisma.user.create({ data: { email, phone, fullName: `Nhân sự kiểm thử ${suffix}`, passwordHash: await bcrypt.hash(password, 10), branchId, userRoles: { create: [{ roleId }] } } });
  createdUserIds.push(row.id);
  return row.id;
}
async function makeStudent(label: string, branchId: string, phone = `090${randomUUID().replace(/-/g, '').slice(0, 7)}`): Promise<string> {
  const user = await prisma.user.create({ data: { email: `hv-${label}-${randomUUID()}@example.invalid`, phone, fullName: `Học viên kiểm thử ${label}`, passwordHash: await bcrypt.hash(password, 10), branchId } });
  createdUserIds.push(user.id);
  const profile = await prisma.studentProfile.create({ data: { userId: user.id, studentCode: `HV${suffix}${randomUUID().slice(0, 5).toUpperCase()}`, parentName: 'Phụ huynh kiểm thử', parentPhone: '0912345678' } });
  createdStudentIds.push(profile.id);
  return profile.id;
}
async function makeClass(input: { branchId: string; courseId: string; code: string; maxStudents: number; dayOfWeek: number; startTime: string; endTime: string; startDate?: string; roomCode?: string; teacherCode?: string }) {
  const room = await prisma.room.create({ data: { branchId: input.branchId, code: input.roomCode ?? `ER-${randomUUID().slice(0, 5)}`, name: 'Phòng ghi danh kiểm thử', floor: 1, capacity: 30 } });
  createdRoomIds.push(room.id);
  const teacherUser = await prisma.user.create({ data: { email: `teacher-${randomUUID()}@example.invalid`, fullName: 'Giảng viên kiểm thử', passwordHash: await bcrypt.hash(password, 10), branchId: input.branchId } });
  createdUserIds.push(teacherUser.id);
  const teacher = await prisma.teacherProfile.create({ data: { userId: teacherUser.id, teacherCode: `GV${input.teacherCode ?? randomUUID().slice(0, 7)}`, hourlyRate: 300000 } });
  createdTeacherIds.push(teacher.id);
  const classRow = await prisma.class.create({ data: { code: input.code, name: `Lớp kiểm thử ${input.code}`, branchId: input.branchId, courseId: input.courseId, mainTeacherId: teacher.id, maxStudents: input.maxStudents, minStudents: 1, startDate: new Date(`${input.startDate ?? START_DATE}T00:00:00+07:00`), endDate: new Date(`${input.startDate ?? START_DATE}T00:00:00+07:00`), status: 'OPEN' } });
  createdClassIds.push(classRow.id);
  await prisma.classSchedule.create({ data: { classId: classRow.id, roomId: room.id, teacherId: teacher.id, dayOfWeek: input.dayOfWeek, startTime: input.startTime, endTime: input.endTime } });
  return classRow.id;
}
function trackEnrollmentFromResponse(enrollment: { id: string; studentId: string; invoices?: Array<{ id: string }> }): void {
  createdEnrollmentIds.push(enrollment.id);
  for (const invoice of enrollment.invoices ?? []) createdInvoiceIds.push(invoice.id);
}

let branchAId = '';
let branchBId = '';
let courseId = '';
let classSeatId = '';
let classSeatOtherId = '';
let classConflictId = '';
let classTransferId = '';
let managerToken = '';
let managerBToken = '';
let createToken = '';
let createWithoutViewToken = '';
let noPermissionToken = '';
let profileAId = '';
let profileBId = '';
let enrollmentForRequest = '';
let voucherId = '';
let leadId = '';

beforeAll(async () => {
  const managerRole = await makeRole(`TEST_ENR_MGR_${suffix}`, ['enrollment.view', 'enrollment.create', 'enrollment.request', 'enrollment.approve', 'system.manage']);
  const localManagerRole = await makeRole(`TEST_ENR_LOCAL_${suffix}`, ['enrollment.view', 'enrollment.create', 'enrollment.request', 'enrollment.approve']);
  const createRole = await makeRole(`TEST_ENR_CREATE_${suffix}`, ['enrollment.create']);
  const noPermissionRole = await makeRole(`TEST_ENR_NONE_${suffix}`, []);
  const branchA = await prisma.branch.create({ data: { code: `EN-A-${suffix}`, name: 'Cơ sở ghi danh A', address: '1 Đường Ghi Danh', phone: '02837250001' } });
  const branchB = await prisma.branch.create({ data: { code: `EN-B-${suffix}`, name: 'Cơ sở ghi danh B', address: '2 Đường Ghi Danh', phone: '02837250002' } });
  branchAId = branchA.id; branchBId = branchB.id; createdBranchIds.push(branchA.id, branchB.id);
  const course = await prisma.course.create({ data: { code: `EN-C-${suffix}`, name: 'Khóa ghi danh kiểm thử', track: 'COMMUNICATION', levelFrom: 'A1', levelTo: 'A2', totalSessions: 8, tuitionFee: 1200000 } });
  courseId = course.id; createdCourseIds.push(course.id);
  const managerEmail = `en-mgr-${randomUUID()}@example.invalid`;
  const localEmail = `en-local-${randomUUID()}@example.invalid`;
  const createEmail = `en-create-${randomUUID()}@example.invalid`;
  const noneEmail = `en-none-${randomUUID()}@example.invalid`;
  await makeUser(managerEmail, managerRole, null);
  await makeUser(localEmail, localManagerRole, branchBId);
  await makeUser(createEmail, createRole, branchAId);
  await makeUser(noneEmail, noPermissionRole, branchAId);
  managerToken = await login(managerEmail);
  managerBToken = await login(localEmail);
  createToken = await login(createEmail);
  createWithoutViewToken = createToken;
  noPermissionToken = await login(noneEmail);

  classSeatId = await makeClass({ branchId: branchAId, courseId, code: `EN-SEAT-${suffix}`, maxStudents: 3, dayOfWeek: START_WEEKDAY, startTime: '08:00', endTime: '09:00' });
  classSeatOtherId = await makeClass({ branchId: branchAId, courseId, code: `EN-OTHER-${suffix}`, maxStudents: 5, dayOfWeek: OTHER_WEEKDAY, startTime: '08:00', endTime: '09:00', startDate: OTHER_START_DATE });
  classConflictId = await makeClass({ branchId: branchAId, courseId, code: `EN-CONFLICT-${suffix}`, maxStudents: 5, dayOfWeek: OTHER_WEEKDAY, startTime: '08:30', endTime: '09:30', startDate: OTHER_START_DATE });
  classTransferId = await makeClass({ branchId: branchAId, courseId, code: `EN-TRANSFER-${suffix}`, maxStudents: 5, dayOfWeek: OTHER_WEEKDAY, startTime: '10:00', endTime: '11:00', startDate: OTHER_START_DATE });
  profileAId = await makeStudent('A', branchAId);
  profileBId = await makeStudent('B', branchAId);
  const profileForeignId = await makeStudent('Ngoai', branchBId);
  createdStudentIds.push(profileForeignId);

  const start = new Date(Date.now() - 60_000);
  const end = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
  const voucher = await prisma.voucher.create({ data: { code: `EN-V-${suffix}`, name: 'Voucher ghi danh kiểm thử', branchId: branchAId, courseId, discountType: 'PERCENT', discountValue: 10, usageLimit: 1, startsAt: start, endsAt: end } });
  voucherId = voucher.id; createdVoucherIds.push(voucher.id);
  const lead = await prisma.lead.create({ data: { fullName: `Lead kiểm thử ${suffix}`, phone: `098${randomUUID().replace(/-/g, '').slice(0, 7)}`, email: `lead-${suffix}@example.invalid`, branchId: branchAId, status: 'TESTED' } });
  leadId = lead.id; createdLeadIds.push(lead.id);
  const enrollment = await prisma.enrollment.create({ data: { studentId: profileAId, classId: classSeatOtherId, tuitionBase: 1200000, finalTuition: 1200000, sessionsBought: 8, sessionsUsed: 2 } });
  enrollmentForRequest = enrollment.id; createdEnrollmentIds.push(enrollment.id);
  const invoice = await prisma.invoice.create({ data: { invoiceNumber: `EN-SEED-${suffix}`, branchId: branchAId, enrollmentId: enrollment.id, subtotal: 1200000, totalAmount: 1200000, dueDate: end } });
  createdInvoiceIds.push(invoice.id);
});

afterAll(async () => {
  // Chỉ dọn đúng các ID do suite này tạo và đã ghi vào mảng theo dõi; không quét/xóa bản ghi khác.
  await prisma.enrollmentRequest.deleteMany({ where: { id: { in: createdRequestIds } } });
  await prisma.payment.deleteMany({ where: { invoiceId: { in: createdInvoiceIds } } });
  await prisma.invoiceInstallment.deleteMany({ where: { invoiceId: { in: createdInvoiceIds } } });
  await prisma.invoice.deleteMany({ where: { id: { in: createdInvoiceIds } } });
  await prisma.enrollment.deleteMany({ where: { id: { in: createdEnrollmentIds } } });
  await prisma.studentProfile.deleteMany({ where: { id: { in: createdStudentIds } } });
  await prisma.leadActivity.deleteMany({ where: { leadId: { in: createdLeadIds } } });
  await prisma.lead.deleteMany({ where: { id: { in: createdLeadIds } } });
  await prisma.voucher.deleteMany({ where: { id: { in: createdVoucherIds } } });
  await prisma.class.deleteMany({ where: { id: { in: createdClassIds } } });
  await prisma.teacherProfile.deleteMany({ where: { id: { in: createdTeacherIds } } });
  await prisma.course.deleteMany({ where: { id: { in: createdCourseIds } } });
  await prisma.room.deleteMany({ where: { id: { in: createdRoomIds } } });
  await prisma.branch.deleteMany({ where: { id: { in: createdBranchIds } } });
  await prisma.refreshToken.deleteMany({ where: { userId: { in: createdUserIds } } });
  await prisma.userRole.deleteMany({ where: { userId: { in: createdUserIds } } });
  await prisma.user.updateMany({ where: { id: { in: createdUserIds } }, data: { status: 'INACTIVE' } });
  await prisma.role.deleteMany({ where: { id: { in: createdRoleIds } } });
});

describe('Lát 3.5 — hồ sơ học viên, ghi danh, trùng lịch và yêu cầu 2 bước', () => {
  it('chặn RBAC, chặn IDOR chéo chi nhánh và giữ fail-closed khi chỉ có enrollment.create', async () => {
    expect((await http().get('/api/students')).status).toBe(401);
    expect((await http().get('/api/students').set('Authorization', `Bearer ${noPermissionToken}`)).status).toBe(403);
    expect((await http().get(`/api/students/${profileAId}`).set('Authorization', `Bearer ${managerBToken}`)).status).toBe(403);
    expect((await http().get('/api/enrollments').set('Authorization', `Bearer ${createWithoutViewToken}`)).status).toBe(403);
    expect((await http().post('/api/enrollments').set('Authorization', `Bearer ${noPermissionToken}`).send({ classId: classSeatId, studentId: profileBId })).status).toBe(403);
    const denied = await http().post('/api/enrollments').set('Authorization', `Bearer ${managerBToken}`).send({ classId: classSeatId, studentId: profileBId });
    expect(denied.status).toBe(403);
  });

  it('ghi danh tạo hóa đơn, tính tiền server-side và chuyển Lead ENROLLED nguyên tử', async () => {
    const response = await http().post('/api/enrollments').set('Authorization', `Bearer ${managerToken}`).send({ classId: classSeatId, leadId, voucherCode: `EN-V-${suffix}`, finalTuition: 1, discountAmount: 99999999 });
    expect(response.status).toBe(201);
    const createdEnrollment = response.body.data.enrollment as { id: string; studentId: string; invoices: Array<{ id: string }> };
    trackEnrollmentFromResponse(createdEnrollment);
    createdStudentIds.push(createdEnrollment.studentId);
    const createdProfile = await prisma.studentProfile.findUniqueOrThrow({ where: { id: createdEnrollment.studentId }, select: { userId: true } });
    createdUserIds.push(createdProfile.userId);
    expect(response.body.data.enrollment.finalTuition).toBe('1080000');
    expect(response.body.data.enrollment.discountAmount).toBe('120000');
    expect(response.body.data.enrollment.invoices[0].totalAmount).toBe('1080000');
    const lead = await prisma.lead.findUniqueOrThrow({ where: { id: leadId } });
    expect(lead.status).toBe('ENROLLED');
    expect(lead.convertedAt).not.toBeNull();
    const studentUsers = await prisma.user.findMany({ where: { phone: lead.phone }, include: { studentProfile: true } });
    expect(studentUsers).toHaveLength(1);
    expect(studentUsers[0].studentProfile).not.toBeNull();
    const voucher = await prisma.voucher.findUniqueOrThrow({ where: { id: voucherId } });
    expect(voucher.usedCount).toBe(1);
  });

  it('chặn trùng lịch học viên theo ClassSchedule và rollback lượt voucher sạch', async () => {
    const rollbackVoucher = await prisma.voucher.create({ data: { code: `EN-RB-${suffix}`, name: 'Voucher rollback', branchId: branchAId, courseId, discountType: 'FIXED_AMOUNT', discountValue: 100000, usageLimit: 5, startsAt: new Date(Date.now() - 60_000), endsAt: new Date(Date.now() + 86_400_000) } });
    createdVoucherIds.push(rollbackVoucher.id);
    const res = await http().post('/api/enrollments').set('Authorization', `Bearer ${managerToken}`).send({ classId: classConflictId, studentId: profileAId, voucherCode: rollbackVoucher.code });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('STUDENT_SCHEDULE_CONFLICT');
    expect((await prisma.voucher.findUniqueOrThrow({ where: { id: rollbackVoucher.id } })).usedCount).toBe(0);
    expect(await prisma.enrollment.count({ where: { studentId: profileAId, classId: classConflictId } })).toBe(0);
  });

  it('ghi danh đồng thời đúng số chỗ còn lại và request thua trả 409 CLASS_FULL', async () => {
    const raceClass = await makeClass({ branchId: branchAId, courseId, code: `EN-RACE-${suffix}`, maxStudents: 1, dayOfWeek: 7, startTime: '13:00', endTime: '14:00', startDate: '2035-01-07' });
    const raceA = await makeStudent('RaceA', branchAId);
    const raceB = await makeStudent('RaceB', branchAId);
    createdStudentIds.push(raceA, raceB);
    const [a, b] = await Promise.all([
      http().post('/api/enrollments').set('Authorization', `Bearer ${managerToken}`).send({ classId: raceClass, studentId: raceA }),
      http().post('/api/enrollments').set('Authorization', `Bearer ${managerToken}`).send({ classId: raceClass, studentId: raceB }),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    const winner = a.status === 201 ? a : b;
    trackEnrollmentFromResponse(winner.body.data.enrollment);
    const loser = a.status === 409 ? a : b;
    expect(loser.body.error.code).toBe('CLASS_FULL');
    expect(await prisma.enrollment.count({ where: { classId: raceClass, status: { in: ['ACTIVE', 'RESERVED'] } } })).toBe(1);
  });

  it('yêu cầu chuyển lớp qua đúng hai bước và tính buổi còn/chênh học phí phía server', async () => {
    const response = await http().post(`/api/enrollments/${enrollmentForRequest}/requests`).set('Authorization', `Bearer ${managerToken}`).send({ type: 'TRANSFER', reason: 'Chuyển lớp phù hợp lịch học hơn', toClassId: classTransferId });
    expect(response.status).toBe(201);
    const requestId = response.body.data.request.id as string;
    createdRequestIds.push(requestId);
    expect(response.body.data.request.status).toBe('SUBMITTED');
    expect(response.body.data.request.remainingSessions).toBe(6);
    expect(response.body.data.request.feeAdjustment).toBe('0');
    const earlyApprove = await http().post(`/api/enrollment-requests/${requestId}/approve`).set('Authorization', `Bearer ${managerToken}`).send({ decision: 'APPROVE' });
    expect(earlyApprove.status).toBe(409);
    expect(earlyApprove.body.error.code).toBe('REQUEST_STATUS_INVALID');
    const reviewed = await http().post(`/api/enrollment-requests/${requestId}/review`).set('Authorization', `Bearer ${managerToken}`).send({ decision: 'REVIEW', note: 'Hồ sơ đủ điều kiện' });
    expect(reviewed.status).toBe(200);
    expect(reviewed.body.data.request.status).toBe('MANAGER_REVIEWED');
    const approved = await http().post(`/api/enrollment-requests/${requestId}/approve`).set('Authorization', `Bearer ${managerToken}`).send({ decision: 'APPROVE' });
    expect(approved.status).toBe(200);
    trackEnrollmentFromResponse(approved.body.data.enrollment);
    if (approved.body.data.invoice?.id) createdInvoiceIds.push(approved.body.data.invoice.id as string);
    expect(approved.body.data.request.status).toBe('APPROVED');
    expect(approved.body.data.enrollment.sessionsBought).toBe(6);
    expect(await prisma.enrollment.findUniqueOrThrow({ where: { id: enrollmentForRequest }, select: { status: true } })).toEqual({ status: 'TRANSFERRED' });
  });
});
