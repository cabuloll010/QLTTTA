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

// Ngày cố định trong tương lai xa để không đụng lịch seed (2026).
const START_DATE = '2031-03-03';
const START_WEEKDAY = (() => { const d = new Date(`${START_DATE}T00:00:00Z`).getUTCDay(); return d === 0 ? 7 : d; })();

function http() {
  return {
    get: (url: string) => request(api).get(url).set('X-Forwarded-For', testIp),
    post: (url: string) => request(api).post(url).set('X-Forwarded-For', testIp),
  };
}

async function login(email: string): Promise<string> {
  const res = await http().post('/api/auth/login').send({ email, password });
  if (res.status !== 200 || !res.body.data?.accessToken) throw new Error(`Không đăng nhập được ${email}: ${res.status}`);
  return res.body.data.accessToken as string;
}

const createdUserIds: string[] = [];
const createdRoleIds: string[] = [];
const createdBranchIds: string[] = [];
const createdRoomIds: string[] = [];
const createdCourseIds: string[] = [];
const createdTeacherIds: string[] = [];

async function makeRole(code: string, permissionCodes: string[]): Promise<string> {
  const permissions = await prisma.permission.findMany({ where: { code: { in: permissionCodes } }, select: { id: true } });
  if (permissions.length !== permissionCodes.length) throw new Error(`Thiếu permission trong seed: ${permissionCodes.join(', ')}`);
  const role = await prisma.role.create({ data: { code, name: `Kiểm thử ${code}`, rolePermissions: { create: permissions.map((p) => ({ permissionId: p.id })) } } });
  createdRoleIds.push(role.id);
  return role.id;
}

async function makeUser(email: string, roleId: string, branchId: string | null): Promise<string> {
  const user = await prisma.user.create({
    data: { email, fullName: 'Tài khoản kiểm thử lớp học', passwordHash: await bcrypt.hash(password, 10), branchId, userRoles: { create: [{ roleId }] } },
  });
  createdUserIds.push(user.id);
  return user.id;
}

async function makeTeacher(suffixLabel: string, branchId: string): Promise<string> {
  const user = await prisma.user.create({
    data: { email: `class-teacher-${suffixLabel}-${randomUUID()}@example.invalid`, fullName: `Giảng viên kiểm thử ${suffixLabel}`, passwordHash: await bcrypt.hash(password, 10), branchId },
  });
  createdUserIds.push(user.id);
  const profile = await prisma.teacherProfile.create({
    data: { userId: user.id, teacherCode: `GV-T-${suffixLabel}-${suffix}`, hourlyRate: 300000 },
  });
  createdTeacherIds.push(profile.id);
  return profile.id;
}

let managerAToken = '';
let managerBToken = '';
let noPermissionToken = '';
let branchAId = '';
let branchBId = '';
let roomA1Id = '';
let roomA2Id = '';
let roomBId = '';
let roomSmallId = '';
let roomInactiveId = '';
let courseId = '';
let teacher1Id = '';
let teacher2Id = '';
let codeSeq = 0;

function nextCode(): string {
  codeSeq += 1;
  return `CL${suffix.slice(0, 4)}${codeSeq}`;
}

function classPayload(overrides: Record<string, unknown> = {}) {
  return {
    code: nextCode(),
    name: 'Lớp kiểm thử xung đột',
    branchId: branchAId,
    courseId,
    mainTeacherId: teacher1Id,
    maxStudents: 10,
    minStudents: 3,
    startDate: START_DATE,
    status: 'OPEN',
    schedules: [{ roomId: roomA1Id, teacherId: teacher1Id, dayOfWeek: START_WEEKDAY, startTime: '18:00', endTime: '19:30' }],
    ...overrides,
  };
}

beforeAll(async () => {
  const managerRoleId = await makeRole(`TEST_CLASS_MGR_${suffix}`, ['class.view', 'class.manage']);
  const noneRoleId = await makeRole(`TEST_CLASS_NONE_${suffix}`, []);

  const branchA = await prisma.branch.create({ data: { code: `CL-A-${suffix}`, name: 'Cơ sở lớp A', address: '1 Đường Lớp Học', phone: '02837230001' } });
  const branchB = await prisma.branch.create({ data: { code: `CL-B-${suffix}`, name: 'Cơ sở lớp B', address: '2 Đường Lớp Học', phone: '02837230002' } });
  createdBranchIds.push(branchA.id, branchB.id);
  branchAId = branchA.id;
  branchBId = branchB.id;

  const mkRoom = async (branchId: string, code: string, capacity: number, status: 'ACTIVE' | 'INACTIVE' | 'MAINTENANCE' = 'ACTIVE') => {
    const room = await prisma.room.create({ data: { branchId, code, name: `Phòng ${code}`, floor: 1, capacity, status } });
    createdRoomIds.push(room.id);
    return room.id;
  };
  roomA1Id = await mkRoom(branchAId, 'A101', 20);
  roomA2Id = await mkRoom(branchAId, 'A102', 20);
  roomSmallId = await mkRoom(branchAId, 'A103', 8);
  roomInactiveId = await mkRoom(branchAId, 'A104', 20, 'MAINTENANCE');
  roomBId = await mkRoom(branchBId, 'B101', 20);

  const course = await prisma.course.create({
    data: { code: `CL-C-${suffix}`, name: 'Khóa kiểm thử lớp', track: 'COMMUNICATION', levelFrom: 'A1', levelTo: 'A2', totalSessions: 4, tuitionFee: 1000000 },
  });
  courseId = course.id;
  createdCourseIds.push(course.id);

  teacher1Id = await makeTeacher('T1', branchAId);
  teacher2Id = await makeTeacher('T2', branchAId);

  const managerAEmail = `class-mgr-a-${randomUUID()}@example.invalid`;
  await makeUser(managerAEmail, managerRoleId, branchAId);
  const managerBEmail = `class-mgr-b-${randomUUID()}@example.invalid`;
  await makeUser(managerBEmail, managerRoleId, branchBId);
  const noneEmail = `class-none-${randomUUID()}@example.invalid`;
  await makeUser(noneEmail, noneRoleId, branchAId);

  managerAToken = await login(managerAEmail);
  managerBToken = await login(managerBEmail);
  noPermissionToken = await login(noneEmail);
});

afterAll(async () => {
  // Thứ tự xóa tôn trọng FK Restrict: lớp (kéo theo lịch/buổi) → bảo trì → phòng → giảng viên → khóa → chi nhánh → người dùng.
  await prisma.class.deleteMany({ where: { courseId } });
  await prisma.roomMaintenance.deleteMany({ where: { roomId: { in: createdRoomIds } } });
  await prisma.room.deleteMany({ where: { id: { in: createdRoomIds } } });
  await prisma.teacherProfile.deleteMany({ where: { id: { in: createdTeacherIds } } });
  await prisma.course.deleteMany({ where: { id: { in: createdCourseIds } } });
  await prisma.branch.deleteMany({ where: { id: { in: createdBranchIds } } });
  await prisma.refreshToken.deleteMany({ where: { userId: { in: createdUserIds } } });
  await prisma.userRole.deleteMany({ where: { userId: { in: createdUserIds } } });
  // Không xóa user: AuditLog.actorId bị SET NULL khi xóa và trigger append-only sẽ chặn. Chỉ vô hiệu hóa.
  await prisma.user.updateMany({ where: { id: { in: createdUserIds } }, data: { status: 'INACTIVE' } });
  await prisma.role.deleteMany({ where: { id: { in: createdRoleIds } } });
  await prisma.$disconnect().catch(() => undefined);
});

describe('POST /api/classes — sức chứa và trùng lịch (Conflict Engine)', () => {
  it('mở lớp hợp lệ và sinh đúng totalSessions buổi học', async () => {
    const res = await http().post('/api/classes').set('Authorization', `Bearer ${managerAToken}`).send(classPayload());
    expect(res.status).toBe(201);
    expect(res.body.data.class.sessionCount).toBe(4);
    const sessions = await prisma.classSession.count({ where: { classId: res.body.data.class.id } });
    expect(sessions).toBe(4);
  });

  it('chặn maxStudents > Room.capacity (409 CLASS_CAPACITY_EXCEEDED)', async () => {
    const res = await http().post('/api/classes').set('Authorization', `Bearer ${managerAToken}`)
      .send(classPayload({ maxStudents: 9, schedules: [{ roomId: roomSmallId, teacherId: teacher1Id, dayOfWeek: START_WEEKDAY, startTime: '08:00', endTime: '09:30' }] }));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CLASS_CAPACITY_EXCEEDED');
  });

  it('chặn trùng phòng với lớp khác (409 SCHEDULE_ROOM_CONFLICT) và không tạo lớp rác', async () => {
    const before = await prisma.class.count({ where: { courseId } });
    const res = await http().post('/api/classes').set('Authorization', `Bearer ${managerAToken}`)
      .send(classPayload({ mainTeacherId: teacher2Id, schedules: [{ roomId: roomA1Id, teacherId: teacher2Id, dayOfWeek: START_WEEKDAY, startTime: '18:30', endTime: '20:00' }] }));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SCHEDULE_ROOM_CONFLICT');
    expect(await prisma.class.count({ where: { courseId } })).toBe(before);
  });

  it('chặn trùng giảng viên chính ở phòng khác (409 SCHEDULE_TEACHER_CONFLICT)', async () => {
    const res = await http().post('/api/classes').set('Authorization', `Bearer ${managerAToken}`)
      .send(classPayload({ schedules: [{ roomId: roomA2Id, teacherId: teacher1Id, dayOfWeek: START_WEEKDAY, startTime: '18:00', endTime: '19:30' }] }));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SCHEDULE_TEACHER_CONFLICT');
  });

  it('chặn trùng trợ giảng đang dạy lớp khác (409 SCHEDULE_TEACHER_CONFLICT)', async () => {
    const res = await http().post('/api/classes').set('Authorization', `Bearer ${managerAToken}`)
      .send(classPayload({
        mainTeacherId: teacher2Id,
        assistantTeacherId: teacher1Id,
        schedules: [{ roomId: roomA2Id, teacherId: teacher2Id, dayOfWeek: START_WEEKDAY, startTime: '18:00', endTime: '19:30' }],
      }));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SCHEDULE_TEACHER_CONFLICT');
  });

  it('cho phép cùng khung giờ nhưng khác phòng và khác giảng viên', async () => {
    const res = await http().post('/api/classes').set('Authorization', `Bearer ${managerAToken}`)
      .send(classPayload({ mainTeacherId: teacher2Id, schedules: [{ roomId: roomA2Id, teacherId: teacher2Id, dayOfWeek: START_WEEKDAY, startTime: '18:00', endTime: '19:30' }] }));
    expect(res.status).toBe(201);
  });

  it('chặn giao RoomMaintenance PLANNED (409 ROOM_MAINTENANCE_CONFLICT)', async () => {
    const maintStart = new Date(`${START_DATE}T10:00:00+07:00`);
    const maintEnd = new Date(`${START_DATE}T12:00:00+07:00`);
    await prisma.roomMaintenance.create({ data: { roomId: roomSmallId, startsAt: maintStart, endsAt: maintEnd, reason: 'Kiểm thử bảo trì', status: 'PLANNED' } });
    const res = await http().post('/api/classes').set('Authorization', `Bearer ${managerAToken}`)
      .send(classPayload({ maxStudents: 5, schedules: [{ roomId: roomSmallId, teacherId: teacher2Id, dayOfWeek: START_WEEKDAY, startTime: '10:30', endTime: '11:30' }], mainTeacherId: teacher2Id }));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ROOM_MAINTENANCE_CONFLICT');
  });

  it('chặn gán phòng không ACTIVE (409 ROOM_UNAVAILABLE)', async () => {
    const res = await http().post('/api/classes').set('Authorization', `Bearer ${managerAToken}`)
      .send(classPayload({ schedules: [{ roomId: roomInactiveId, teacherId: teacher1Id, dayOfWeek: START_WEEKDAY, startTime: '07:00', endTime: '08:00' }] }));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ROOM_UNAVAILABLE');
  });

  it('chặn gán phòng của chi nhánh khác (IDOR chéo chi nhánh, 403)', async () => {
    const res = await http().post('/api/classes').set('Authorization', `Bearer ${managerAToken}`)
      .send(classPayload({ schedules: [{ roomId: roomBId, teacherId: teacher1Id, dayOfWeek: START_WEEKDAY, startTime: '07:00', endTime: '08:00' }] }));
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('quản lý chi nhánh B không mở được lớp ở chi nhánh A (403)', async () => {
    const res = await http().post('/api/classes').set('Authorization', `Bearer ${managerBToken}`).send(classPayload());
    expect(res.status).toBe(403);
  });

  it('người không có class.manage bị 403 RBAC', async () => {
    const res = await http().post('/api/classes').set('Authorization', `Bearer ${noPermissionToken}`).send(classPayload());
    expect(res.status).toBe(403);
  });

  it('từ chối payload sai: giờ kết thúc trước giờ bắt đầu (400)', async () => {
    const res = await http().post('/api/classes').set('Authorization', `Bearer ${managerAToken}`)
      .send(classPayload({ schedules: [{ roomId: roomA2Id, teacherId: teacher1Id, dayOfWeek: START_WEEKDAY, startTime: '20:00', endTime: '18:00' }] }));
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});
