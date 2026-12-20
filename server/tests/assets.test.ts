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

function http() {
  return {
    get: (url: string) => request(api).get(url).set('X-Forwarded-For', testIp),
    post: (url: string) => request(api).post(url).set('X-Forwarded-For', testIp),
    put: (url: string) => request(api).put(url).set('X-Forwarded-For', testIp),
  };
}

async function login(email: string): Promise<string> {
  const res = await http().post('/api/auth/login').send({ email, password });
  if (res.status !== 200 || !res.body.data?.accessToken) throw new Error(`Không đăng nhập được ${email}: ${res.status}`);
  return res.body.data.accessToken as string;
}

const branchIds: string[] = [];
const roomIds: string[] = [];
const assetIds: string[] = [];
const userIds: string[] = [];
const roleIds: string[] = [];

async function makeRole(code: string, permissionCodes: string[]): Promise<string> {
  const permissions = await prisma.permission.findMany({ where: { code: { in: permissionCodes } }, select: { id: true } });
  if (permissions.length !== permissionCodes.length) throw new Error('Thiếu permission asset trong seed');
  const role = await prisma.role.create({
    data: { code, name: `Kiểm thử ${code}`, rolePermissions: { create: permissions.map((p) => ({ permissionId: p.id })) } },
  });
  roleIds.push(role.id);
  return role.id;
}

async function makeUser(email: string, roleId: string | null, branchId: string | null): Promise<string> {
  const user = await prisma.user.create({
    data: {
      email,
      fullName: 'Tài khoản kiểm thử tài sản',
      passwordHash: await bcrypt.hash(password, 10),
      branchId,
      ...(roleId ? { userRoles: { create: [{ roleId }] } } : {}),
    },
  });
  userIds.push(user.id);
  return user.id;
}

let branchAId = '';
let branchBId = '';
let roomAId = '';
let roomA2Id = '';
let roomBId = '';
let assetAId = '';
let managerAToken = '';
let managerBToken = '';
let viewerToken = '';
let noPermissionToken = '';
let managerAId = '';

beforeAll(async () => {
  const managerRoleId = await makeRole(`TEST_ASSET_MGR_${suffix}`, ['asset.view', 'asset.manage']);
  const viewerRoleId = await makeRole(`TEST_ASSET_VIEW_${suffix}`, ['asset.view']);

  const branchA = await prisma.branch.create({ data: { code: `AS-A-${suffix}`, name: 'Cơ sở tài sản A', address: '10 Đường Thiết Bị, TP.HCM', phone: '02837229911' } });
  const branchB = await prisma.branch.create({ data: { code: `AS-B-${suffix}`, name: 'Cơ sở tài sản B', address: '20 Đường Thiết Bị, TP.HCM', phone: '02837229912' } });
  branchAId = branchA.id;
  branchBId = branchB.id;
  branchIds.push(branchA.id, branchB.id);

  const roomA = await prisma.room.create({ data: { branchId: branchA.id, code: `AS-P01-${suffix}`, name: 'Phòng tài sản A1', floor: 1, capacity: 24 } });
  const roomA2 = await prisma.room.create({ data: { branchId: branchA.id, code: `AS-P02-${suffix}`, name: 'Phòng tài sản A2', floor: 2, capacity: 24 } });
  const roomB = await prisma.room.create({ data: { branchId: branchB.id, code: `AS-P01-${suffix}`, name: 'Phòng tài sản B1', floor: 1, capacity: 24 } });
  roomAId = roomA.id;
  roomA2Id = roomA2.id;
  roomBId = roomB.id;
  roomIds.push(roomA.id, roomA2.id, roomB.id);

  const asset = await prisma.asset.create({
    data: { roomId: roomA.id, code: `AS-MC-${suffix}`, name: 'Máy chiếu kiểm thử', category: 'Máy chiếu', nextMaintainAt: new Date(Date.now() - 86400000), status: 'GOOD' },
  });
  assetAId = asset.id;
  assetIds.push(asset.id);

  const managerAEmail = `asset-mgr-a-${randomUUID()}@example.invalid`;
  managerAId = await makeUser(managerAEmail, managerRoleId, branchA.id);
  const managerBEmail = `asset-mgr-b-${randomUUID()}@example.invalid`;
  await makeUser(managerBEmail, managerRoleId, branchB.id);
  const viewerEmail = `asset-viewer-${randomUUID()}@example.invalid`;
  await makeUser(viewerEmail, viewerRoleId, branchA.id);
  const noPermissionEmail = `asset-none-${randomUUID()}@example.invalid`;
  await makeUser(noPermissionEmail, null, branchA.id);

  managerAToken = await login(managerAEmail);
  managerBToken = await login(managerBEmail);
  viewerToken = await login(viewerEmail);
  noPermissionToken = await login(noPermissionEmail);
});

afterAll(async () => {
  await prisma.assetMaintenanceLog.deleteMany({ where: { assetId: { in: assetIds } } });
  await prisma.asset.deleteMany({ where: { id: { in: assetIds } } });
  await prisma.room.deleteMany({ where: { id: { in: roomIds } } });
  await prisma.branch.deleteMany({ where: { id: { in: branchIds } } });
  await prisma.refreshToken.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.userRole.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.updateMany({ where: { id: { in: userIds } }, data: { status: 'INACTIVE' } });
  await prisma.role.deleteMany({ where: { id: { in: roleIds } } });
  await prisma.$disconnect();
});

describe('Tài sản & Thiết bị theo phòng (2.2)', () => {
  it('asset.view/asset.manage có trong seed; chặn 401/403; liệt kê chỉ trong phạm vi chi nhánh', async () => {
    const seeded = await prisma.permission.findMany({ where: { code: { in: ['asset.view', 'asset.manage'] } }, select: { code: true } });
    expect(seeded.map((row) => row.code).sort()).toEqual(['asset.manage', 'asset.view']);

    expect((await http().get('/api/assets')).status).toBe(401);
    expect((await http().get('/api/assets').set('Authorization', `Bearer ${noPermissionToken}`)).status).toBe(403);

    const list = await http().get('/api/assets').set('Authorization', `Bearer ${managerAToken}`);
    expect(list.status).toBe(200);
    expect(list.body.data.assets.map((asset: { id: string }) => asset.id)).toContain(assetAId);

    // Lọc branchId khác chi nhánh được gán không làm lộ dữ liệu.
    const otherBranch = await http().get(`/api/assets?branchId=${branchBId}`).set('Authorization', `Bearer ${managerAToken}`);
    expect(otherBranch.status).toBe(200);
    expect(otherBranch.body.data.assets).toHaveLength(0);
  });

  it('tạo tài sản trong scope; validation 400; trùng mã 409; phòng ngoài scope 403', async () => {
    const created = await http().post('/api/assets').set('Authorization', `Bearer ${managerAToken}`).send({
      roomId: roomAId, code: `AS-TV-${suffix}`, name: 'Màn hình kiểm thử', category: 'Màn hình', serialNumber: 'SN-THU-001',
      purchaseDate: '2026-01-10', purchasePrice: 2500000, nextMaintainAt: '2027-01-10',
    });
    expect(created.status).toBe(201);
    assetIds.push(created.body.data.asset.id as string);
    expect(created.body.data.asset).toMatchObject({ status: 'GOOD', roomId: roomAId, dueState: 'DUE_SOON' });

    const duplicate = await http().post('/api/assets').set('Authorization', `Bearer ${managerAToken}`).send({ roomId: roomAId, code: `AS-TV-${suffix}`, name: 'Màn hình khác', category: 'Màn hình' });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('ASSET_CODE_EXISTS');

    const invalid = await http().post('/api/assets').set('Authorization', `Bearer ${managerAToken}`).send({ roomId: roomAId, code: 'x', name: '', category: 'x', purchasePrice: -1 });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');

    const outside = await http().post('/api/assets').set('Authorization', `Bearer ${managerAToken}`).send({ roomId: roomBId, code: `AS-OUT-${suffix}`, name: 'Ngoài scope', category: 'Thiết bị' });
    expect(outside.status).toBe(403);
  });

  it('lọc due=overdue, room, status và summary dựa trên nextMaintainAt', async () => {
    const overdue = await http().get('/api/assets?due=overdue').set('Authorization', `Bearer ${managerAToken}`);
    expect(overdue.status).toBe(200);
    expect(overdue.body.data.assets.map((asset: { id: string }) => asset.id)).toContain(assetAId);

    const filtered = await http().get(`/api/assets?roomId=${roomAId}&status=GOOD`).set('Authorization', `Bearer ${managerAToken}`);
    expect(filtered.status).toBe(200);
    expect(filtered.body.data.assets.every((asset: { roomId: string; status: string }) => asset.roomId === roomAId && asset.status === 'GOOD')).toBe(true);

    expect((await http().get('/api/assets?status=INVALID').set('Authorization', `Bearer ${managerAToken}`)).status).toBe(400);

    const summary = await http().get('/api/assets/maintenance-summary').set('Authorization', `Bearer ${managerAToken}`);
    expect(summary.status).toBe(200);
    expect(summary.body.data.summary.overdue).toBeGreaterThanOrEqual(1);
  });

  it('đổi roomId: phải nằm trong scope cả phòng cũ và phòng mới (cross-branch → 403, không ghi)', async () => {
    const within = await http().put(`/api/assets/${assetAId}`).set('Authorization', `Bearer ${managerAToken}`).send({ roomId: roomA2Id });
    expect(within.status).toBe(200);
    expect(within.body.data.asset.roomId).toBe(roomA2Id);

    // Quản lý A có scope phòng cũ nhưng phòng đích thuộc chi nhánh B → 403, dữ liệu không đổi.
    const denied = await http().put(`/api/assets/${assetAId}`).set('Authorization', `Bearer ${managerAToken}`).send({ roomId: roomBId });
    expect(denied.status).toBe(403);
    expect((await prisma.asset.findUniqueOrThrow({ where: { id: assetAId } })).roomId).toBe(roomA2Id);

    // Quản lý B không có scope phòng cũ (chi nhánh A) → 403 ngay từ bước đầu.
    const reverse = await http().put(`/api/assets/${assetAId}`).set('Authorization', `Bearer ${managerBToken}`).send({ roomId: roomBId });
    expect(reverse.status).toBe(403);
    expect((await prisma.asset.findUniqueOrThrow({ where: { id: assetAId } })).roomId).toBe(roomA2Id);

    const deniedAudit = await prisma.auditLog.findFirst({ where: { actorId: managerAId, action: 'AUTHZ_DENIED', entity: 'Asset', entityId: assetAId } });
    expect(deniedAudit).not.toBeNull();
  });

  it('báo hỏng tạo log + NEED_REPAIR + AuditLog; xử lý xong đưa về GOOD; xử lý lặp 409', async () => {
    const report = await http().post(`/api/assets/${assetAId}/logs`).set('Authorization', `Bearer ${managerAToken}`).send({ issue: 'Máy chiếu chớp tắt, cần kiểm tra nguồn điện' });
    expect(report.status).toBe(201);
    const logId = report.body.data.log.id as string;
    expect(report.body.data.log).toMatchObject({ repairedAt: null });
    expect((await prisma.asset.findUniqueOrThrow({ where: { id: assetAId } })).status).toBe('NEED_REPAIR');
    expect(await prisma.auditLog.findFirst({ where: { actorId: managerAId, action: 'ASSET_ISSUE_REPORTED', entityId: logId } })).not.toBeNull();

    expect((await http().put(`/api/assets/${assetAId}/logs/${logId}/resolve`).set('Authorization', `Bearer ${managerAToken}`).send({ resolution: '', cost: -20 })).status).toBe(400);

    const resolved = await http().put(`/api/assets/${assetAId}/logs/${logId}/resolve`).set('Authorization', `Bearer ${managerAToken}`)
      .send({ resolution: 'Thay adapter nguồn và kiểm tra điện áp', cost: 380000, nextMaintainAt: '2027-03-01' });
    expect(resolved.status).toBe(200);
    expect(resolved.body.data.log.repairedAt).toBeTruthy();
    const afterResolve = await prisma.asset.findUniqueOrThrow({ where: { id: assetAId } });
    expect(afterResolve.status).toBe('GOOD');
    expect(afterResolve.nextMaintainAt?.toISOString().slice(0, 10)).toBe('2027-03-01');
    expect(await prisma.auditLog.findFirst({ where: { actorId: managerAId, action: 'ASSET_REPAIR_RESOLVED', entityId: logId } })).not.toBeNull();

    const repeated = await http().put(`/api/assets/${assetAId}/logs/${logId}/resolve`).set('Authorization', `Bearer ${managerAToken}`).send({ resolution: 'Lặp lại', cost: 0 });
    expect(repeated.status).toBe(409);
    expect(repeated.body.error.code).toBe('LOG_ALREADY_RESOLVED');
  });

  it('asset.view chỉ đọc; không báo hỏng/sửa; chi nhánh khác bị 403 khi đọc tài sản và nhật ký', async () => {
    expect((await http().get(`/api/assets/${assetAId}`).set('Authorization', `Bearer ${viewerToken}`)).status).toBe(200);
    expect((await http().put(`/api/assets/${assetAId}`).set('Authorization', `Bearer ${viewerToken}`).send({ name: 'Không được sửa' })).status).toBe(403);
    expect((await http().post(`/api/assets/${assetAId}/logs`).set('Authorization', `Bearer ${viewerToken}`).send({ issue: 'Không được báo hỏng' })).status).toBe(403);
    expect((await http().get(`/api/assets/${assetAId}`).set('Authorization', `Bearer ${managerBToken}`)).status).toBe(403);
    expect((await http().get(`/api/assets/${assetAId}/logs`).set('Authorization', `Bearer ${managerBToken}`)).status).toBe(403);
  });
});
