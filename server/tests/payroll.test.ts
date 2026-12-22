import bcrypt from 'bcrypt';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';
const api = createApp(); const key = randomUUID().slice(0, 8).toUpperCase(); const password = 'PayrollTest!2026';
const roles: string[] = []; const users: string[] = []; const branches: string[] = []; const courses: string[] = []; const teachers: string[] = []; const rooms: string[] = []; const classes: string[] = []; const sessions: string[] = []; const logs: string[] = []; const payrolls: string[] = []; const foreignLogIds: string[] = []; let foreignBranchId = '';
let branchId = ''; let managerToken = ''; let approverToken = ''; let otherToken = ''; let teacherToken = ''; let managerRole = ''; let monthForTest = '';
const email = (p: string) => `${p}.${key.toLowerCase()}@example.invalid`; const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
async function makeRole(label: string, permissions: string[]) { const ps = await prisma.permission.findMany({ where: { code: { in: permissions } }, select: { id: true } }); expect(ps).toHaveLength(permissions.length); const r = await prisma.role.create({ data: { code: `PR_${key}_${label}`, name: `Kiểm thử lương ${label}`, rolePermissions: { create: ps.map(p => ({ permissionId: p.id })) } } }); roles.push(r.id); return r.id; }
async function makeUser(prefix: string, roleId: string, branch: string | null) { const u = await prisma.user.create({ data: { email: email(prefix), fullName: `Nhân sự ${prefix} ${key}`, passwordHash: await bcrypt.hash(password, 10), branchId: branch, userRoles: { create: [{ roleId }] } } }); users.push(u.id); return u.id; }
async function token(prefix: string) { const r = await request(api).post('/api/auth/login').set('X-Forwarded-For', `10.${Math.floor(Math.random()*200)+1}.${Math.floor(Math.random()*200)+1}.${Math.floor(Math.random()*200)+1}`).send({ email: email(prefix), password }); expect(r.status).toBe(200); return r.body.data.accessToken as string; }

beforeAll(async () => {
  expect(process.env.DATABASE_URL ?? '').toContain('meridian_erp_e2e');
  managerRole = await makeRole('MGR', ['payroll.manage']); const approveRole = await makeRole('APP', ['payroll.approve']); const ownRole = await makeRole('OWN', ['payroll.view_own']);
  const branch = await prisma.branch.create({ data: { code: `PR${key}`, name: 'Cơ sở lương kiểm thử', address: '3 Đường Lương, TP.HCM', phone: '02837110001' } }); branchId = branch.id; branches.push(branch.id);
  const foreignBranch = await prisma.branch.create({ data: { code: `PX${key}`, name: 'Cơ sở ngoài phạm vi chốt', address: '4 Đường Lương, TP.HCM', phone: '02837110002' } }); foreignBranchId = foreignBranch.id; branches.push(foreignBranch.id);
  const manager = await makeUser('manager', managerRole, branchId); const approver = await makeUser('approver', approveRole, branchId); const other = await makeUser('other', managerRole, null); const teacherUser = await makeUser('teacher', ownRole, branchId);
  managerToken = await token('manager'); approverToken = await token('approver'); otherToken = await token('other'); teacherToken = await token('teacher');
  const teacher = await prisma.teacherProfile.create({ data: { userId: teacherUser, teacherCode: `PRT${key}`, hourlyRate: 300000 } }); teachers.push(teacher.id);
  const course = await prisma.course.create({ data: { code: `PRC${key}`, name: 'Khóa công dạy', track: 'COMMUNICATION', levelFrom: 'A1', levelTo: 'A2', totalSessions: 4, tuitionFee: 1000000 } }); courses.push(course.id);
  const room = await prisma.room.create({ data: { branchId, code: `PRR${key}`, name: 'Phòng công dạy', capacity: 12 } }); rooms.push(room.id);
  const target = new Date(); target.setUTCDate(8); target.setUTCHours(18, 0, 0, 0); const monthKey = `${target.getUTCFullYear()}-${String(target.getUTCMonth()+1).padStart(2,'0')}`;
  const cls = await prisma.class.create({ data: { code: `PRCL${key}`, name: 'Lớp công dạy', branchId, courseId: course.id, mainTeacherId: teacher.id, maxStudents: 12, minStudents: 1, startDate: target, endDate: new Date(target.getTime()+86400000), status: 'COMPLETED' } }); classes.push(cls.id);
  const session = await prisma.classSession.create({ data: { classId: cls.id, roomId: room.id, teacherId: teacher.id, sessionNumber: 1, sessionDate: target, startTime: '18:00', endTime: '19:30', status: 'COMPLETED' } }); sessions.push(session.id);
  const foreignClass = await prisma.class.create({ data: { code: `PXCL${key}`, name: 'Lớp ngoài phạm vi chốt', branchId: foreignBranchId, courseId: course.id, mainTeacherId: teacher.id, maxStudents: 12, minStudents: 1, startDate: target, endDate: new Date(target.getTime()+86400000), status: 'COMPLETED' } }); classes.push(foreignClass.id);
  const foreignSession = await prisma.classSession.create({ data: { classId: foreignClass.id, roomId: room.id, teacherId: teacher.id, sessionNumber: 2, sessionDate: target, startTime: '18:00', endTime: '19:00', status: 'COMPLETED' } }); sessions.push(foreignSession.id);
  const foreignLog = await prisma.teachingLog.create({ data: { teacherId: teacher.id, sessionId: foreignSession.id, role: 'MAIN', hours: 1, rate: 300000, amount: 300000, monthKey, approved: false } }); foreignLogIds.push(foreignLog.id);
  monthForTest = monthKey;
});

afterAll(async () => {
  await prisma.auditLog.deleteMany({ where: { entity: { in: ['TeachingLog', 'Payroll'] }, entityId: { in: [...logs, ...payrolls] } } }).catch(() => undefined);
  await prisma.payroll.deleteMany({ where: { id: { in: payrolls } } }); await prisma.teachingLog.deleteMany({ where: { id: { in: logs } } }); await prisma.classSession.deleteMany({ where: { id: { in: sessions } } }); await prisma.class.deleteMany({ where: { id: { in: classes } } }); await prisma.room.deleteMany({ where: { id: { in: rooms } } }); await prisma.teacherProfile.deleteMany({ where: { id: { in: teachers } } }); await prisma.course.deleteMany({ where: { id: { in: courses } } }); await prisma.refreshToken.deleteMany({ where: { userId: { in: users } } }); await prisma.userRole.deleteMany({ where: { userId: { in: users } } }); await prisma.user.updateMany({ where: { id: { in: users } }, data: { status: 'INACTIVE' } }); await prisma.branch.deleteMany({ where: { id: { in: branches } } }); await prisma.role.deleteMany({ where: { id: { in: roles } } });
});

describe('Lát 5.3 — Nhân sự, chấm công giờ dạy và bảng lương', () => {
  it('tổng hợp công dạy, điều chỉnh thưởng/phạt, chốt khóa và giới hạn chi nhánh', async () => {
    const month = monthForTest;
    const generated = await request(api).post('/api/payroll/teaching-logs/generate').set(auth(managerToken)).send({ monthKey: month, branchId });
    expect(generated.status, JSON.stringify(generated.body)).toBe(201); expect(generated.body.data.generated).toBe(1);
    const again = await request(api).post('/api/payroll/teaching-logs/generate').set(auth(managerToken)).send({ monthKey: month, branchId }); expect(again.status).toBe(201); expect(again.body.data.generated).toBe(1);
    const list = await request(api).get(`/api/payroll/teaching-logs?monthKey=${month}`).set(auth(managerToken)); expect(list.status).toBe(200); expect(list.body.data.rows).toHaveLength(1);
    const log = list.body.data.rows[0] as { id: string; hours: string; rate: string; amount: string }; logs.push(log.id); expect(log.hours).toBe('1.5'); expect(log.rate).toBe('300000'); expect(log.amount).toBe('450000');
    const oneHour = await prisma.classSession.create({ data: { classId: classes[0], roomId: rooms[0], teacherId: teachers[0], sessionNumber: 3, sessionDate: new Date(new Date(`${month}-10T18:00:00Z`).getTime()), startTime: '18:00', endTime: '19:00', status: 'COMPLETED' } }); sessions.push(oneHour.id);
    const twoHour = await prisma.classSession.create({ data: { classId: classes[0], roomId: rooms[0], teacherId: teachers[0], sessionNumber: 4, sessionDate: new Date(new Date(`${month}-11T18:00:00Z`).getTime()), startTime: '18:00', endTime: '20:00', status: 'COMPLETED' } }); sessions.push(twoHour.id);
    const extra = await request(api).post('/api/payroll/teaching-logs/generate').set(auth(managerToken)).send({ monthKey: month, branchId }); expect(extra.status).toBe(201);
    const varied = await prisma.teachingLog.findMany({ where: { sessionId: { in: [oneHour.id, twoHour.id] } }, select: { hours: true, amount: true } }); expect(varied.map((item) => [item.hours.toString(), item.amount.toString()])).toEqual([['1', '300000'], ['2', '600000']]);
    logs.push(...(await prisma.teachingLog.findMany({ where: { sessionId: { in: [oneHour.id, twoHour.id] } }, select: { id: true } })).map((item) => item.id));
    const finalized = await request(api).post('/api/payroll/finalize').set(auth(managerToken)).send({ monthKey: month, branchId }); expect(finalized.status, JSON.stringify(finalized.body)).toBe(200);
    const payroll = finalized.body.data.rows[0] as { id: string; baseSalary: string; totalHours: string; status: string }; payrolls.push(payroll.id); expect(payroll.baseSalary).toBe('1350000'); expect(payroll.totalHours).toBe('4.5'); expect(payroll.status).toBe('DRAFT');
    expect((await prisma.teachingLog.findUniqueOrThrow({ where: { id: foreignLogIds[0] }, select: { approved: true } })).approved).toBe(false);
    expect((await request(api).put(`/api/payroll/teaching-logs/${log.id}`).set(auth(managerToken)).send({ hours: 2 })).status).toBe(409);
    expect((await request(api).post('/api/payroll/status').set(auth(managerToken)).send({ monthKey: month, branchId, status: 'PAID' })).status).toBe(409);
    const adjusted = await request(api).put(`/api/payroll/${payroll.id}/adjust`).set(auth(managerToken)).send({ bonus: 50000, deduction: 20000, note: 'Thưởng chuyên cần, trừ đi muộn' }); expect(adjusted.status).toBe(200); expect(adjusted.body.data.payroll.netPay).toBe('1380000');
    const reviewed = await request(api).post('/api/payroll/status').set(auth(managerToken)).send({ monthKey: month, branchId, status: 'REVIEWED' }); expect(reviewed.status).toBe(200);
    const approved = await request(api).post('/api/payroll/status').set(auth(approverToken)).send({ monthKey: month, branchId, status: 'APPROVED' }); expect(approved.status).toBe(200); expect(approved.body.data.status).toBe('APPROVED');
    expect((await request(api).put(`/api/payroll/${payroll.id}/adjust`).set(auth(managerToken)).send({ bonus: 1, deduction: 0 })).status).toBe(409);
    expect((await request(api).post('/api/payroll/finalize').set(auth(otherToken)).send({ monthKey: month, branchId })).status).toBe(403);
    expect((await request(api).get(`/api/payroll?monthKey=${month}`).set(auth(teacherToken))).body.data.rows.every((row: { teacher: { user: { id: string } } }) => row.teacher.user.id === users[3])).toBe(true);
    expect((await request(api).post('/api/payroll/finalize').set(auth(teacherToken)).send({ monthKey: month })).status).toBe(403);
  });
});
