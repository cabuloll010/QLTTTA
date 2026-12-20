import bcrypt from 'bcrypt';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';

const api = createApp();
const password = 'TestPassword!2026';
const suffix = randomUUID().slice(0, 6).toUpperCase();
const testIp = `10.${Math.floor(Math.random() * 250) + 1}.${Math.floor(Math.random() * 250) + 1}.${Math.floor(Math.random() * 250) + 1}`;

function http() {
  return {
    get: (url: string) => request(api).get(url).set('X-Forwarded-For', testIp),
    post: (url: string) => request(api).post(url).set('X-Forwarded-For', testIp),
    put: (url: string) => request(api).put(url).set('X-Forwarded-For', testIp),
  };
}

async function login(email: string): Promise<string> {
  const res = await http().post('/api/auth/login').send({ email, password });
  if (res.status !== 200 || !res.body.data?.accessToken) {
    throw new Error(`Không đăng nhập được ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return res.body.data.accessToken as string;
}

const userIds: string[] = [];
const branchIds: string[] = [];
const roleIds: string[] = [];

async function createRole(code: string, permissions: string[]): Promise<string> {
  const rows = await prisma.permission.findMany({ where: { code: { in: permissions } }, select: { id: true, code: true } });
  if (rows.length !== permissions.length) throw new Error(`Thiếu permission trong seed: ${permissions.join(', ')}`);
  const role = await prisma.role.create({
    data: {
      code,
      name: `Kiểm thử ${code}`,
      isSystem: false,
      rolePermissions: { create: rows.map((row) => ({ permissionId: row.id })) },
    },
  });
  roleIds.push(role.id);
  return role.id;
}

async function createUser(email: string, roleId: string | null, branchId: string | null = null): Promise<string> {
  const user = await prisma.user.create({
    data: {
      email,
      fullName: 'Tài khoản kiểm thử Chi nhánh',
      passwordHash: await bcrypt.hash(password, 10),
      branchId,
      ...(roleId ? { userRoles: { create: [{ roleId }] } } : {}),
    },
  });
  userIds.push(user.id);
  return user.id;
}

let superAdminToken = '';
let superAdminId = '';
let managerTokenA = '';
let managerIdA = '';
let managerTokenB = '';
let managerIdB = '';
let viewerToken = '';
let noPermToken = '';
let branchAId = '';
let branchBId = '';
let roomAId = '';
let roomBId = '';

beforeAll(async () => {
  const superAdminRole = await prisma.role.findUniqueOrThrow({ where: { code: 'SUPER_ADMIN' } });
  const managerRoleId = await createRole(`TEST_BR_MGR_${suffix}`, ['branch.view', 'branch.manage', 'room.view', 'room.manage']);
  const viewerRoleId = await createRole(`TEST_BR_VIEW_${suffix}`, ['branch.view', 'room.view']);

  const branchA = await prisma.branch.create({
    data: { code: `TEST-A-${suffix}`, name: 'Chi nhánh kiểm thử A', address: '1 Đường Kiểm Thử, TP.HCM', phone: '02837229901' },
  });
  const branchB = await prisma.branch.create({
    data: { code: `TEST-B-${suffix}`, name: 'Chi nhánh kiểm thử B', address: '2 Đường Kiểm Thử, TP.HCM', phone: '02837229902' },
  });
  branchAId = branchA.id;
  branchBId = branchB.id;
  branchIds.push(branchA.id, branchB.id);

  const roomA = await prisma.room.create({
    data: { branchId: branchA.id, code: `P01-${suffix}`, name: 'Phòng kiểm thử A1', floor: 1, capacity: 24 },
  });
  const roomB = await prisma.room.create({
    data: { branchId: branchB.id, code: `P01-${suffix}`, name: 'Phòng kiểm thử B1', floor: 1, capacity: 24 },
  });
  roomAId = roomA.id;
  roomBId = roomB.id;

  const superEmail = `branch-super-${randomUUID()}@example.invalid`;
  superAdminId = await createUser(superEmail, superAdminRole.id, branchA.id);
  const managerAEmail = `branch-mgr-a-${randomUUID()}@example.invalid`;
  managerIdA = await createUser(managerAEmail, managerRoleId, branchA.id);
  const managerBEmail = `branch-mgr-b-${randomUUID()}@example.invalid`;
  managerIdB = await createUser(managerBEmail, managerRoleId, branchB.id);
  const viewerEmail = `branch-viewer-${randomUUID()}@example.invalid`;
  await createUser(viewerEmail, viewerRoleId, branchA.id);
  const noPermEmail = `branch-none-${randomUUID()}@example.invalid`;
  await createUser(noPermEmail, null, branchA.id);

  superAdminToken = await login(superEmail);
  managerTokenA = await login(managerAEmail);
  managerTokenB = await login(managerBEmail);
  viewerToken = await login(viewerEmail);
  noPermToken = await login(noPermEmail);
});

afterAll(async () => {
  await prisma.roomMaintenance.deleteMany({ where: { roomId: { in: [roomAId, roomBId] } } });
  await prisma.room.deleteMany({ where: { branchId: { in: branchIds } } });
  await prisma.branch.deleteMany({ where: { id: { in: branchIds } } });
  await prisma.refreshToken.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.userRole.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.updateMany({ where: { id: { in: userIds } }, data: { status: 'INACTIVE' } });
  await prisma.role.deleteMany({ where: { id: { in: roleIds } } });
  await prisma.$disconnect();
});

describe('Chi nhánh, phòng học theo tầng & lịch bảo trì (2.1)', () => {
  it('chặn 401 khi thiếu token, 403 khi thiếu quyền branch.view / room.view', async () => {
    expect((await http().get('/api/branches')).status).toBe(401);
    expect((await http().get('/api/branches').set('Authorization', `Bearer ${noPermToken}`)).status).toBe(403);

    const viewerBranches = await http().get('/api/branches').set('Authorization', `Bearer ${viewerToken}`);
    expect(viewerBranches.status).toBe(200);
    expect(viewerBranches.body.data.branches.map((b: { id: string }) => b.id)).toEqual([branchAId]);

    const viewerCreate = await http()
      .post('/api/branches')
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({ code: `NOPE-${suffix}`, name: 'Không được tạo', address: 'Địa chỉ hợp lệ', phone: '02837229999' });
    expect(viewerCreate.status).toBe(403);
  });

  it('lọc chi nhánh theo phạm vi, từ khóa và trạng thái', async () => {
    const all = await http().get('/api/branches').set('Authorization', `Bearer ${superAdminToken}`);
    expect(all.status).toBe(200);
    const allIds = all.body.data.branches.map((b: { id: string }) => b.id);
    expect(allIds).toEqual(expect.arrayContaining([branchAId, branchBId]));

    const searchA = await http().get(`/api/branches?q=${encodeURIComponent(`TEST-A-${suffix}`)}`).set('Authorization', `Bearer ${superAdminToken}`);
    expect(searchA.status).toBe(200);
    expect(searchA.body.data.branches.map((b: { id: string }) => b.id)).toEqual([branchAId]);

    const badStatus = await http().get('/api/branches?status=deleted').set('Authorization', `Bearer ${superAdminToken}`);
    expect(badStatus.status).toBe(400);
    expect(badStatus.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('SUPER_ADMIN tạo chi nhánh, ghi AuditLog; trùng mã 409; dữ liệu sai 400', async () => {
    const code = `TEST-C-${suffix}`;
    const created = await http()
      .post('/api/branches')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ code, name: 'Cơ sở kiểm thử C', address: '3 Đường Kiểm Thử, TP.HCM', phone: '02837229903', email: 'cosoc@example.invalid' });
    expect(created.status).toBe(201);
    branchIds.push(created.body.data.branch.id);

    const audit = await prisma.auditLog.findFirst({ where: { actorId: superAdminId, action: 'BRANCH_CREATED', entityId: created.body.data.branch.id } });
    expect(audit).not.toBeNull();
    expect(audit?.ipAddress).toBeTruthy();
    expect(audit?.afterJson).toMatchObject({ code });

    const duplicate = await http()
      .post('/api/branches')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ code, name: 'Trùng mã', address: '4 Đường Kiểm Thử, TP.HCM', phone: '02837229904' });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('BRANCH_CODE_EXISTS');

    const invalid = await http()
      .post('/api/branches')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ code: 'mã sai', name: '', address: 'x', phone: 'abc', email: 'khong-phai-email' });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('chặn IDOR chi nhánh: quản lý chi nhánh B không đọc/sửa/xem phòng của chi nhánh A (403 + Audit AUTHZ_DENIED)', async () => {
    expect((await http().get(`/api/branches/${branchAId}`).set('Authorization', `Bearer ${managerTokenB}`)).status).toBe(403);
    expect(
      (await http().put(`/api/branches/${branchAId}`).set('Authorization', `Bearer ${managerTokenB}`).send({ name: 'Chiếm chi nhánh' })).status,
    ).toBe(403);
    expect((await http().get(`/api/branches/${branchAId}/rooms`).set('Authorization', `Bearer ${managerTokenB}`)).status).toBe(403);
    expect(
      (
        await http()
          .post(`/api/branches/${branchAId}/rooms`)
          .set('Authorization', `Bearer ${managerTokenB}`)
          .send({ code: 'HACK', name: 'Phòng lạ', floor: 1, capacity: 20 })
      ).status,
    ).toBe(403);
    expect(
      (
        await http()
          .put(`/api/branches/${branchBId}/rooms/${roomAId}`)
          .set('Authorization', `Bearer ${managerTokenB}`)
          .send({ name: 'Đổi chéo phòng' })
      ).status,
    ).toBe(403);

    const deniedAudit = await prisma.auditLog.findFirst({
      where: { actorId: managerIdB, action: 'AUTHZ_DENIED', entity: 'Branch', entityId: branchAId },
    });
    expect(deniedAudit).not.toBeNull();
    // Dữ liệu gốc không bị thay đổi.
    const room = await prisma.room.findUniqueOrThrow({ where: { id: roomAId } });
    expect(room.name).toBe('Phòng kiểm thử A1');
  });

  it('quản lý chi nhánh A xem sơ đồ phòng, lọc theo trạng thái, thêm và cập nhật phòng; validation 400', async () => {
    const rooms = await http().get(`/api/branches/${branchAId}/rooms`).set('Authorization', `Bearer ${managerTokenA}`);
    expect(rooms.status).toBe(200);
    expect(rooms.body.data.rooms).toEqual(expect.arrayContaining([expect.objectContaining({ id: roomAId, capacity: 24, floor: 1 })]));

    const badFilter = await http().get(`/api/branches/${branchAId}/rooms?status=BAD`).set('Authorization', `Bearer ${managerTokenA}`);
    expect(badFilter.status).toBe(400);

    const created = await http()
      .post(`/api/branches/${branchAId}/rooms`)
      .set('Authorization', `Bearer ${managerTokenA}`)
      .send({ code: `P02-${suffix}`, name: 'Phòng kiểm thử A2', floor: 3, capacity: 24, note: 'Có máy chiếu' });
    expect(created.status).toBe(201);
    const newRoomId = created.body.data.room.id as string;
    expect(created.body.data.room).toMatchObject({ floor: 3, capacity: 24, status: 'ACTIVE' });

    const dupRoom = await http()
      .post(`/api/branches/${branchAId}/rooms`)
      .set('Authorization', `Bearer ${managerTokenA}`)
      .send({ code: `P02-${suffix}`, name: 'Trùng mã', floor: 3, capacity: 24 });
    expect(dupRoom.status).toBe(409);
    expect(dupRoom.body.error.code).toBe('ROOM_CODE_EXISTS');

    const badRoom = await http()
      .post(`/api/branches/${branchAId}/rooms`)
      .set('Authorization', `Bearer ${managerTokenA}`)
      .send({ code: 'P03', name: '', floor: 999, capacity: 0 });
    expect(badRoom.status).toBe(400);
    expect(badRoom.body.error.code).toBe('VALIDATION_ERROR');

    const updated = await http()
      .put(`/api/branches/${branchAId}/rooms/${newRoomId}`)
      .set('Authorization', `Bearer ${managerTokenA}`)
      .send({ status: 'MAINTENANCE', capacity: 24 });
    expect(updated.status).toBe(200);
    expect(updated.body.data.room).toMatchObject({ status: 'MAINTENANCE', capacity: 24 });

    const audit = await prisma.auditLog.findFirst({ where: { actorId: managerIdA, action: 'ROOM_UPDATED', entityId: newRoomId } });
    expect(audit?.beforeJson).toMatchObject({ status: 'ACTIVE' });
    expect(audit?.afterJson).toMatchObject({ status: 'MAINTENANCE' });
  });

  it('lịch bảo trì phòng: tạo, chặn trùng khoảng thời gian (409), cập nhật trạng thái và audit', async () => {
    const start = '2026-12-22T01:00:00.000Z';
    const end = '2026-12-22T03:00:00.000Z';
    const created = await http()
      .post(`/api/branches/${branchAId}/rooms/${roomAId}/maintenances`)
      .set('Authorization', `Bearer ${managerTokenA}`)
      .send({ startsAt: start, endsAt: end, reason: 'Bảo trì máy chiếu và điều hòa' });
    expect(created.status).toBe(201);
    const maintenanceId = created.body.data.maintenance.id as string;
    expect(created.body.data.maintenance).toMatchObject({ status: 'PLANNED', reason: 'Bảo trì máy chiếu và điều hòa' });

    // Trùng lặp khoảng thời gian → 409.
    const overlap = await http()
      .post(`/api/branches/${branchAId}/rooms/${roomAId}/maintenances`)
      .set('Authorization', `Bearer ${managerTokenA}`)
      .send({ startsAt: '2026-12-22T02:00:00.000Z', endsAt: '2026-12-22T04:00:00.000Z', reason: 'Trùng lịch' });
    expect(overlap.status).toBe(409);
    expect(overlap.body.error.code).toBe('ROOM_MAINTENANCE_OVERLAP');

    // Kết thúc trước khi bắt đầu → 400.
    const badRange = await http()
      .post(`/api/branches/${branchAId}/rooms/${roomAId}/maintenances`)
      .set('Authorization', `Bearer ${managerTokenA}`)
      .send({ startsAt: end, endsAt: start, reason: 'Khoảng ngược' });
    expect(badRange.status).toBe(400);
    expect(badRange.body.error.code).toBe('VALIDATION_ERROR');

    // Quản lý B không được tạo/xem lịch của phòng chi nhánh A → 403.
    const crossCreate = await http()
      .post(`/api/branches/${branchBId}/rooms/${roomAId}/maintenances`)
      .set('Authorization', `Bearer ${managerTokenB}`)
      .send({ startsAt: '2026-12-25T01:00:00.000Z', endsAt: '2026-12-25T02:00:00.000Z', reason: 'Vượt chi nhánh' });
    expect(crossCreate.status).toBe(403);

    const done = await http()
      .put(`/api/branches/${branchAId}/rooms/${roomAId}/maintenances/${maintenanceId}`)
      .set('Authorization', `Bearer ${managerTokenA}`)
      .send({ status: 'DONE' });
    expect(done.status).toBe(200);
    expect(done.body.data.maintenance.status).toBe('DONE');

    // Lịch DONE không còn chặn khoảng giờ cũ → tạo lịch mới trùng giờ được phép.
    const afterDone = await http()
      .post(`/api/branches/${branchAId}/rooms/${roomAId}/maintenances`)
      .set('Authorization', `Bearer ${managerTokenA}`)
      .send({ startsAt: start, endsAt: end, reason: 'Bảo trì bổ sung' });
    expect(afterDone.status).toBe(201);

    const list = await http()
      .get(`/api/branches/${branchAId}/rooms/${roomAId}/maintenances`)
      .set('Authorization', `Bearer ${managerTokenA}`);
    expect(list.status).toBe(200);
    expect(list.body.data.maintenances).toHaveLength(2);

    const audit = await prisma.auditLog.findFirst({ where: { actorId: managerIdA, action: 'ROOM_MAINTENANCE_UPDATED', entityId: maintenanceId } });
    expect(audit?.beforeJson).toMatchObject({ status: 'PLANNED' });
    expect(audit?.afterJson).toMatchObject({ status: 'DONE' });

    // Dọn lịch kiểm thử còn lại.
    await prisma.roomMaintenance.deleteMany({ where: { roomId: roomAId } });
  });

  it('id không phải UUID / không tồn tại trả 404, không lộ lỗi 500', async () => {
    expect((await http().get('/api/branches/abc').set('Authorization', `Bearer ${superAdminToken}`)).status).toBe(404);
    expect((await http().get(`/api/branches/${randomUUID()}`).set('Authorization', `Bearer ${superAdminToken}`)).status).toBe(404);
    expect((await http().get(`/api/branches/${branchAId}/rooms/abc`).set('Authorization', `Bearer ${managerTokenA}`)).status).toBe(404);
  });
});
