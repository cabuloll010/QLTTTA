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

// Ngày cố định xa tương lai, khác với classes.test.ts (2031-03-03) để không đụng dữ liệu nhau.
const START_DATE = '2032-06-07';

function weekdayOf(ymd: string): number {
  const day = new Date(`${ymd}T00:00:00Z`).getUTCDay();
  return day === 0 ? 7 : day;
}
const START_WEEKDAY = weekdayOf(START_DATE);
const OTHER_WEEKDAY = (START_WEEKDAY % 7) + 1;

/** Ngày đầu tiên >= startYmd rơi đúng thứ `weekday`. */
function firstDateOn(startYmd: string, weekday: number): string {
  for (let i = 0; i < 7; i += 1) {
    const d = new Date(new Date(`${startYmd}T00:00:00Z`).getTime() + i * 86_400_000);
    const ymd = d.toISOString().slice(0, 10);
    if (weekdayOf(ymd) === weekday) return ymd;
  }
  throw new Error('Không tìm được thứ cần thiết');
}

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

async function makeUser(email: string, roleId: string, branchId: string | null): Promise<void> {
  const user = await prisma.user.create({
    data: { email, fullName: 'Tài khoản kiểm thử xung đột lịch', passwordHash: await bcrypt.hash(password, 10), branchId, userRoles: { create: [{ roleId }] } },
  });
  createdUserIds.push(user.id);
}

async function makeTeacher(label: string, branchId: string): Promise<string> {
  const user = await prisma.user.create({
    data: { email: `sched-teacher-${label}-${randomUUID()}@example.invalid`, fullName: `Giảng viên xung đột ${label}`, passwordHash: await bcrypt.hash(password, 10), branchId },
  });
  createdUserIds.push(user.id);
  const profile = await prisma.teacherProfile.create({
    data: { userId: user.id, teacherCode: `GV-S-${label}-${suffix}`, hourlyRate: 300000 },
  });
  createdTeacherIds.push(profile.id);
  return profile.id;
}

let managerToken = '';
let managerBToken = '';
let branchAId = '';
let branchBId = '';
let courseId = '';
let roomR1 = '';
let roomR2 = '';
let roomR3 = '';
let roomR4 = '';
let roomRaceA = '';
let roomRaceB = '';
let roomRaceC = '';
let teacherT1 = '';
let teacherT2 = '';
let teacherT3 = '';
let teacherRace1 = '';
let teacherRace2 = '';
let codeSeq = 0;

function nextCode(): string {
  codeSeq += 1;
  return `SC${suffix.slice(0, 4)}${codeSeq}`;
}

function payload(overrides: Record<string, unknown> = {}) {
  return {
    code: nextCode(),
    name: 'Lớp kiểm thử xung đột lịch',
    branchId: branchAId,
    courseId,
    mainTeacherId: teacherT1,
    maxStudents: 10,
    minStudents: 3,
    startDate: START_DATE,
    status: 'OPEN',
    schedules: [{ roomId: roomR1, teacherId: teacherT1, dayOfWeek: START_WEEKDAY, startTime: '18:00', endTime: '19:30' }],
    ...overrides,
  };
}

beforeAll(async () => {
  const mgrRoleId = await makeRole(`TEST_SCHED_MGR_${suffix}`, ['class.view', 'class.manage']);

  const branchA = await prisma.branch.create({ data: { code: `SC-A-${suffix}`, name: 'Cơ sở xung đột A', address: '3 Đường Xung Đột', phone: '02837240001' } });
  const branchB = await prisma.branch.create({ data: { code: `SC-B-${suffix}`, name: 'Cơ sở xung đột B', address: '4 Đường Xung Đột', phone: '02837240002' } });
  createdBranchIds.push(branchA.id, branchB.id);
  branchAId = branchA.id;
  branchBId = branchB.id;

  const mkRoom = async (branchId: string, code: string) => {
    const room = await prisma.room.create({ data: { branchId, code, name: `Phòng ${code}`, floor: 2, capacity: 20, status: 'ACTIVE' } });
    createdRoomIds.push(room.id);
    return room.id;
  };
  roomR1 = await mkRoom(branchAId, 'S201');
  roomR2 = await mkRoom(branchAId, 'S202');
  roomR3 = await mkRoom(branchAId, 'S203');
  roomR4 = await mkRoom(branchAId, 'S204');
  roomRaceA = await mkRoom(branchAId, 'S211');
  roomRaceB = await mkRoom(branchAId, 'S212');
  roomRaceC = await mkRoom(branchAId, 'S213');
  await mkRoom(branchBId, 'S301');

  const course = await prisma.course.create({
    data: { code: `SC-C-${suffix}`, name: 'Khóa kiểm thử xung đột lịch', track: 'COMMUNICATION', levelFrom: 'A1', levelTo: 'A2', totalSessions: 4, tuitionFee: 1000000 },
  });
  courseId = course.id;
  createdCourseIds.push(course.id);

  teacherT1 = await makeTeacher('T1', branchAId);
  teacherT2 = await makeTeacher('T2', branchAId);
  teacherT3 = await makeTeacher('T3', branchAId);
  teacherRace1 = await makeTeacher('R1', branchAId);
  teacherRace2 = await makeTeacher('R2', branchAId);

  const mgrA = `sched-mgr-a-${randomUUID()}@example.invalid`;
  const mgrB = `sched-mgr-b-${randomUUID()}@example.invalid`;
  await makeUser(mgrA, mgrRoleId, branchAId);
  await makeUser(mgrB, mgrRoleId, branchBId);
  managerToken = await login(mgrA);
  managerBToken = await login(mgrB);
});

afterAll(async () => {
  // Xóa lớp trước (kéo theo lịch và buổi học theo Cascade), rồi đến phòng/giảng viên/khóa/chi nhánh.
  await prisma.class.deleteMany({ where: { OR: [{ courseId }, { mainTeacherId: { in: createdTeacherIds } }, { assistantTeacherId: { in: createdTeacherIds } }] } });
  await prisma.roomMaintenance.deleteMany({ where: { roomId: { in: createdRoomIds } } });
  await prisma.room.deleteMany({ where: { id: { in: createdRoomIds } } });
  await prisma.teacherProfile.deleteMany({ where: { id: { in: createdTeacherIds } } });
  await prisma.course.deleteMany({ where: { id: { in: createdCourseIds } } });
  await prisma.branch.deleteMany({ where: { id: { in: createdBranchIds } } });
  await prisma.refreshToken.deleteMany({ where: { userId: { in: createdUserIds } } });
  await prisma.userRole.deleteMany({ where: { userId: { in: createdUserIds } } });
  // Không xóa user vì AuditLog append-only; chỉ vô hiệu hóa.
  await prisma.user.updateMany({ where: { id: { in: createdUserIds } }, data: { status: 'INACTIVE' } });
  await prisma.role.deleteMany({ where: { id: { in: createdRoleIds } } });
  await prisma.$disconnect().catch(() => undefined);
});

describe('Conflict Engine 3 chiều — phòng học và giảng viên/trợ giảng', () => {
  it('chiều phòng: chặn trùng phòng với lịch tuần của lớp khác (409 SCHEDULE_ROOM_CONFLICT)', async () => {
    const seed = await http().post('/api/classes').set('Authorization', `Bearer ${managerToken}`)
      .send(payload({ schedules: [{ roomId: roomR2, teacherId: teacherT1, dayOfWeek: START_WEEKDAY, startTime: '18:00', endTime: '19:30' }] }));
    expect(seed.status).toBe(201);

    const res = await http().post('/api/classes').set('Authorization', `Bearer ${managerToken}`)
      .send(payload({ mainTeacherId: teacherT2, schedules: [{ roomId: roomR2, teacherId: teacherT2, dayOfWeek: START_WEEKDAY, startTime: '19:00', endTime: '20:30' }] }));
    expect(res.status).toBe(409);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('SCHEDULE_ROOM_CONFLICT');
  });

  it('chiều giảng viên: chặn trùng giảng viên với lịch tuần lớp khác ở phòng khác (409 SCHEDULE_TEACHER_CONFLICT)', async () => {
    const res = await http().post('/api/classes').set('Authorization', `Bearer ${managerToken}`)
      .send(payload({ schedules: [{ roomId: roomR3, teacherId: teacherT1, dayOfWeek: START_WEEKDAY, startTime: '18:30', endTime: '20:00' }] }));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SCHEDULE_TEACHER_CONFLICT');
  });

  it('chiều phòng theo buổi thực tế: chặn trùng với ClassSession đã có (không phải lịch tuần)', async () => {
    // Lớp giữ chỗ có lịch thứ START_WEEKDAY. Gắn thêm một buổi lệch (đổi lịch) vào ngày thứ OTHER_WEEKDAY.
    const holder = await http().post('/api/classes').set('Authorization', `Bearer ${managerToken}`)
      .send(payload({ schedules: [{ roomId: roomR4, teacherId: teacherT3, dayOfWeek: START_WEEKDAY, startTime: '07:00', endTime: '08:00' }], mainTeacherId: teacherT3 }));
    expect(holder.status).toBe(201);
    const rescheduledDate = firstDateOn(START_DATE, OTHER_WEEKDAY);
    await prisma.classSession.create({
      data: {
        classId: holder.body.data.class.id,
        roomId: roomR4,
        teacherId: teacherT3,
        sessionNumber: 99,
        sessionDate: new Date(`${rescheduledDate}T00:00:00.000Z`),
        startTime: '15:00',
        endTime: '16:30',
      },
    });

    // Lớp mới dùng phòng R4 vào thứ OTHER_WEEKDAY 15:30–17:00, không trùng lịch tuần nào; chỉ trùng ClassSession.
    const res = await http().post('/api/classes').set('Authorization', `Bearer ${managerToken}`)
      .send(payload({ mainTeacherId: teacherT2, schedules: [{ roomId: roomR4, teacherId: teacherT2, dayOfWeek: OTHER_WEEKDAY, startTime: '15:30', endTime: '17:00' }] }));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SCHEDULE_ROOM_CONFLICT');
  });

  it('chiều giảng viên theo buổi thực tế: chặn trùng với buổi dạy đã có của giảng viên (409 SCHEDULE_TEACHER_CONFLICT)', async () => {
    // Buổi lệch ở trên thuộc giảng viên T3 tại phòng R4 lúc 15:00–16:30; lớp mới dùng T3 ở phòng R1 cùng ngày.
    const res = await http().post('/api/classes').set('Authorization', `Bearer ${managerToken}`)
      .send(payload({ mainTeacherId: teacherT3, schedules: [{ roomId: roomR1, teacherId: teacherT3, dayOfWeek: OTHER_WEEKDAY, startTime: '16:00', endTime: '17:30' }] }));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('SCHEDULE_TEACHER_CONFLICT');
  });

  it('cho phép cùng khung giờ khi khác phòng và khác giảng viên (happy path)', async () => {
    const res = await http().post('/api/classes').set('Authorization', `Bearer ${managerToken}`)
      .send(payload({ mainTeacherId: teacherRace2, schedules: [{ roomId: roomRaceC, teacherId: teacherRace2, dayOfWeek: START_WEEKDAY, startTime: '18:00', endTime: '19:30' }] }));
    expect(res.status).toBe(201);
    expect(res.body.data.class.sessionCount).toBe(4);
  });

  it('từ chối trợ giảng trùng giảng viên chính (400 VALIDATION_ERROR)', async () => {
    const res = await http().post('/api/classes').set('Authorization', `Bearer ${managerToken}`)
      .send(payload({ mainTeacherId: teacherT2, assistantTeacherId: teacherT2, schedules: [{ roomId: roomR1, teacherId: teacherT2, dayOfWeek: START_WEEKDAY, startTime: '06:00', endTime: '07:00' }] }));
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('quản lý chi nhánh B không mở lớp ở chi nhánh A (403)', async () => {
    const res = await http().post('/api/classes').set('Authorization', `Bearer ${managerBToken}`).send(payload());
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });
});

describe('Race condition — 2 request đồng thời qua transaction Serializable', () => {
  it('2 lớp cùng phòng, cùng khung giờ gửi đồng thời: đúng 1 thành công, 1 bị 409 rõ ràng', async () => {
    const slot = { dayOfWeek: START_WEEKDAY, startTime: '09:00', endTime: '10:30' };
    const reqA = http().post('/api/classes').set('Authorization', `Bearer ${managerToken}`)
      .send(payload({ mainTeacherId: teacherRace1, schedules: [{ ...slot, roomId: roomRaceA, teacherId: teacherRace1 }] }));
    const reqB = http().post('/api/classes').set('Authorization', `Bearer ${managerToken}`)
      .send(payload({ mainTeacherId: teacherRace2, schedules: [{ ...slot, roomId: roomRaceA, teacherId: teacherRace2 }] }));
    const [a, b] = await Promise.all([reqA, reqB]);
    const statuses = [a.status, b.status].sort();
    expect(statuses).toEqual([201, 409]);
    const loser = a.status === 409 ? a : b;
    expect(['SCHEDULE_CONFLICT', 'SCHEDULE_ROOM_CONFLICT']).toContain(loser.body.error.code);
    // Kiểm tra DB: chỉ đúng 1 lớp đã ghi vào phòng này ở khung giờ đó.
    const rows = await prisma.classSchedule.count({ where: { roomId: roomRaceA, dayOfWeek: START_WEEKDAY, startTime: '09:00' } });
    expect(rows).toBe(1);
  });

  it('2 lớp khác phòng nhưng cùng giảng viên chính, gửi đồng thời: đúng 1 thành công', async () => {
    const teacherSlot = { dayOfWeek: START_WEEKDAY, startTime: '11:00', endTime: '12:30' };
    const reqA = http().post('/api/classes').set('Authorization', `Bearer ${managerToken}`)
      .send(payload({ mainTeacherId: teacherRace1, schedules: [{ ...teacherSlot, roomId: roomRaceB, teacherId: teacherRace1 }] }));
    const reqB = http().post('/api/classes').set('Authorization', `Bearer ${managerToken}`)
      .send(payload({ mainTeacherId: teacherRace1, schedules: [{ ...teacherSlot, roomId: roomRaceC, teacherId: teacherRace1 }] }));
    const [a, b] = await Promise.all([reqA, reqB]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    const loser = a.status === 409 ? a : b;
    expect(['SCHEDULE_CONFLICT', 'SCHEDULE_TEACHER_CONFLICT']).toContain(loser.body.error.code);
  });
});
