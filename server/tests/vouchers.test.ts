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
    delete: (url: string) => request(api).delete(url).set('X-Forwarded-For', testIp),
  };
}

async function login(email: string): Promise<string> {
  const response = await http().post('/api/auth/login').send({ email, password });
  if (response.status !== 200 || !response.body.data?.accessToken) {
    throw new Error(`Không đăng nhập được ${email}: HTTP ${response.status}`);
  }
  return response.body.data.accessToken as string;
}

const roleIds: string[] = [];
const userIds: string[] = [];
const branchIds: string[] = [];
const courseIds: string[] = [];

async function makeRole(code: string, permissionCodes: string[]): Promise<string> {
  const permissions = await prisma.permission.findMany({
    where: { code: { in: permissionCodes } },
    select: { id: true, code: true },
  });
  if (permissions.length !== permissionCodes.length) {
    throw new Error(`Thiếu permission trong seed: ${permissionCodes.join(', ')}`);
  }
  const role = await prisma.role.create({
    data: {
      code,
      name: `Kiểm thử ${code}`,
      rolePermissions: { create: permissions.map((permission) => ({ permissionId: permission.id })) },
    },
  });
  roleIds.push(role.id);
  return role.id;
}

async function makeUser(email: string, roleId: string, branchId: string | null): Promise<string> {
  const user = await prisma.user.create({
    data: {
      email,
      fullName: `Nhân sự kiểm thử ${suffix}`,
      passwordHash: await bcrypt.hash(password, 10),
      branchId,
      userRoles: { create: [{ roleId }] },
    },
  });
  userIds.push(user.id);
  return user.id;
}

const now = new Date();
const past = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
const nearPast = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000).toISOString();
const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
const nextWeek = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();

let chainToken = '';
let localAToken = '';
let localBToken = '';
let crmToken = '';
let enrollToken = '';
let financeViewToken = '';
let branchAId = '';
let branchBId = '';
let courseAId = '';
let courseBId = '';
let globalVoucherId = '';
let branchAVoucherId = '';
let branchBVoucherId = '';

function voucherBody(overrides: Record<string, unknown> = {}) {
  return {
    code: `TMP-${randomUUID().slice(0, 6).toUpperCase()}-${suffix}`,
    name: `Ưu đãi kiểm thử ${suffix}`,
    discountType: 'PERCENT',
    discountValue: 10,
    minOrderAmount: 0,
    usageLimit: 5,
    startsAt: nearPast,
    endsAt: nextWeek,
    ...overrides,
  };
}

beforeAll(async () => {
  const chainRoleId = await makeRole(`TEST_VCH_CHAIN_${suffix}`, ['finance.invoice_manage', 'system.manage']);
  const localRoleId = await makeRole(`TEST_VCH_LOCAL_${suffix}`, ['finance.invoice_manage']);
  const crmRoleId = await makeRole(`TEST_VCH_CRM_${suffix}`, ['crm.view']);
  const enrollRoleId = await makeRole(`TEST_VCH_ENROLL_${suffix}`, ['enrollment.create']);
  const financeViewRoleId = await makeRole(`TEST_VCH_VIEW_${suffix}`, ['finance.view']);

  const branchA = await prisma.branch.create({
    data: { code: `VCH-A-${suffix}`, name: 'Cơ sở Voucher A', address: '1 Đường Ưu Đãi, TP.HCM', phone: '02837231001' },
  });
  const branchB = await prisma.branch.create({
    data: { code: `VCH-B-${suffix}`, name: 'Cơ sở Voucher B', address: '2 Đường Ưu Đãi, TP.HCM', phone: '02837231002' },
  });
  branchAId = branchA.id;
  branchBId = branchB.id;
  branchIds.push(branchA.id, branchB.id);

  const courseA = await prisma.course.create({
    data: {
      code: `VCHA-${suffix}`,
      name: `Khóa Voucher A ${suffix}`,
      track: 'COMMUNICATION',
      levelFrom: 'A1',
      levelTo: 'A2',
      totalSessions: 24,
      tuitionFee: 4800000,
    },
  });
  const courseB = await prisma.course.create({
    data: {
      code: `VCHB-${suffix}`,
      name: `Khóa Voucher B ${suffix}`,
      track: 'IELTS',
      levelFrom: 'B1',
      levelTo: 'B2',
      totalSessions: 30,
      tuitionFee: 6500000,
    },
  });
  courseAId = courseA.id;
  courseBId = courseB.id;
  courseIds.push(courseA.id, courseB.id);

  const chainEmail = `vch-chain-${randomUUID()}@example.invalid`;
  const localAEmail = `vch-local-a-${randomUUID()}@example.invalid`;
  const localBEmail = `vch-local-b-${randomUUID()}@example.invalid`;
  const crmEmail = `vch-crm-${randomUUID()}@example.invalid`;
  const enrollEmail = `vch-enroll-${randomUUID()}@example.invalid`;
  const financeViewEmail = `vch-view-${randomUUID()}@example.invalid`;

  await makeUser(chainEmail, chainRoleId, null);
  await makeUser(localAEmail, localRoleId, branchAId);
  await makeUser(localBEmail, localRoleId, branchBId);
  await makeUser(crmEmail, crmRoleId, branchAId);
  await makeUser(enrollEmail, enrollRoleId, branchAId);
  await makeUser(financeViewEmail, financeViewRoleId, branchAId);

  chainToken = await login(chainEmail);
  localAToken = await login(localAEmail);
  localBToken = await login(localBEmail);
  crmToken = await login(crmEmail);
  enrollToken = await login(enrollEmail);
  financeViewToken = await login(financeViewEmail);

  const globalCreate = await http()
    .post('/api/vouchers')
    .set('Authorization', `Bearer ${chainToken}`)
    .send(voucherBody({ code: `GLOB-${suffix}`, name: 'Ưu đãi toàn chuỗi', usageLimit: 50 }));
  expect(globalCreate.status).toBe(201);
  globalVoucherId = globalCreate.body.data.voucher.id;

  const branchACreate = await http()
    .post('/api/vouchers')
    .set('Authorization', `Bearer ${localAToken}`)
    .send(
      voucherBody({
        code: `BRA-${suffix}`,
        name: 'Học bổng chi nhánh A',
        branchId: branchAId,
        courseId: courseAId,
        discountType: 'PERCENT',
        discountValue: 15,
        minOrderAmount: 1000000,
        maxDiscount: 300000,
        usageLimit: 5,
      }),
    );
  expect(branchACreate.status).toBe(201);
  branchAVoucherId = branchACreate.body.data.voucher.id;

  const branchBCreate = await http()
    .post('/api/vouchers')
    .set('Authorization', `Bearer ${localBToken}`)
    .send(
      voucherBody({
        code: `BRB-${suffix}`,
        name: 'Ưu đãi chi nhánh B',
        branchId: branchBId,
        discountType: 'FIXED_AMOUNT',
        discountValue: 50000,
        usageLimit: 10,
      }),
    );
  expect(branchBCreate.status).toBe(201);
  branchBVoucherId = branchBCreate.body.data.voucher.id;
});

afterAll(async () => {
  await prisma.voucher.deleteMany({ where: { code: { contains: suffix } } });
  await prisma.course.deleteMany({ where: { id: { in: courseIds } } });
  await prisma.refreshToken.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.userRole.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.updateMany({ where: { id: { in: userIds } }, data: { status: 'INACTIVE' } });
  await prisma.branch.deleteMany({ where: { id: { in: branchIds } } });
  await prisma.role.deleteMany({ where: { id: { in: roleIds } } });
});

describe('Voucher, Học bổng & Combo (3.4)', () => {
  it('phân quyền finance.invoice_manage và chặn IDOR theo chi nhánh; voucher toàn chuỗi chỉ role toàn chuỗi sửa', async () => {
    const permissionCodes = ['finance.invoice_manage', 'crm.view', 'enrollment.create', 'system.manage'];
    const permissions = await prisma.permission.findMany({ where: { code: { in: permissionCodes } }, select: { code: true } });
    expect(permissions.map((row) => row.code).sort()).toEqual([...permissionCodes].sort());

    expect((await http().get('/api/vouchers')).status).toBe(401);
    expect((await http().get('/api/vouchers').set('Authorization', `Bearer ${financeViewToken}`)).status).toBe(403);
    expect(
      (await http().post('/api/vouchers').set('Authorization', `Bearer ${financeViewToken}`).send(voucherBody())).status,
    ).toBe(403);

    const localList = await http().get(`/api/vouchers?q=${suffix}&limit=100`).set('Authorization', `Bearer ${localAToken}`);
    expect(localList.status).toBe(200);
    const localIds = localList.body.data.vouchers.map((voucher: { id: string }) => voucher.id);
    expect(localIds).toContain(branchAVoucherId);
    expect(localIds).toContain(globalVoucherId);
    expect(localIds).not.toContain(branchBVoucherId);

    expect(
      (await http().get(`/api/vouchers?branchId=${branchBId}`).set('Authorization', `Bearer ${localAToken}`)).status,
    ).toBe(403);
    expect(
      (await http().get(`/api/vouchers/${branchBVoucherId}`).set('Authorization', `Bearer ${localAToken}`)).status,
    ).toBe(403);
    expect(
      (await http().get(`/api/vouchers/${globalVoucherId}`).set('Authorization', `Bearer ${localAToken}`)).status,
    ).toBe(200);

    const chainList = await http().get(`/api/vouchers?q=${suffix}&limit=100`).set('Authorization', `Bearer ${chainToken}`);
    expect(chainList.status).toBe(200);
    const chainIds = chainList.body.data.vouchers.map((voucher: { id: string }) => voucher.id);
    expect(chainIds).toEqual(expect.arrayContaining([branchAVoucherId, branchBVoucherId, globalVoucherId]));

    expect(
      (
        await http()
          .put(`/api/vouchers/${globalVoucherId}`)
          .set('Authorization', `Bearer ${localAToken}`)
          .send({ isActive: false })
      ).status,
    ).toBe(403);
    expect(
      (await http().delete(`/api/vouchers/${globalVoucherId}`).set('Authorization', `Bearer ${localAToken}`)).status,
    ).toBe(403);
    expect(
      (
        await http()
          .put(`/api/vouchers/${branchBVoucherId}`)
          .set('Authorization', `Bearer ${localAToken}`)
          .send({ name: 'Chiếm voucher chi nhánh khác' })
      ).status,
    ).toBe(403);
    expect(
      (
        await http()
          .put(`/api/vouchers/${globalVoucherId}`)
          .set('Authorization', `Bearer ${chainToken}`)
          .send({ name: 'Ưu đãi toàn chuỗi cập nhật' })
      ).status,
    ).toBe(200);

    expect(
      (
        await http()
          .post('/api/vouchers')
          .set('Authorization', `Bearer ${localAToken}`)
          .send(voucherBody({ code: `NULL-${suffix}`, branchId: null }))
      ).status,
    ).toBe(403);
    expect(
      (
        await http()
          .post('/api/vouchers')
          .set('Authorization', `Bearer ${localAToken}`)
          .send(voucherBody({ code: `OTH-${suffix}`, branchId: branchBId }))
      ).status,
    ).toBe(403);
  });

  it('tạo/cập nhật/xóa voucher với validation đầy đủ, chuẩn hóa mã và AuditLog', async () => {
    const badPercent = await http()
      .post('/api/vouchers')
      .set('Authorization', `Bearer ${localAToken}`)
      .send(voucherBody({ code: `BADP-${suffix}`, discountType: 'PERCENT', discountValue: 150 }));
    expect(badPercent.status).toBe(400);
    expect(badPercent.body.error.code).toBe('VALIDATION_ERROR');

    const badDates = await http()
      .post('/api/vouchers')
      .set('Authorization', `Bearer ${localAToken}`)
      .send(voucherBody({ code: `BADD-${suffix}`, startsAt: nextWeek, endsAt: past }));
    expect(badDates.status).toBe(400);
    expect(badDates.body.error.code).toBe('VALIDATION_ERROR');

    const badLimit = await http()
      .post('/api/vouchers')
      .set('Authorization', `Bearer ${localAToken}`)
      .send(voucherBody({ code: `BADL-${suffix}`, usageLimit: 0 }));
    expect(badLimit.status).toBe(400);

    const duplicate = await http()
      .post('/api/vouchers')
      .set('Authorization', `Bearer ${localAToken}`)
      .send(voucherBody({ code: `GLOB-${suffix}`, branchId: branchAId }));
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('VOUCHER_CODE_EXISTS');

    const missingBranch = await http()
      .post('/api/vouchers')
      .set('Authorization', `Bearer ${chainToken}`)
      .send(voucherBody({ code: `NOBR-${suffix}`, branchId: randomUUID() }));
    expect(missingBranch.status).toBe(404);

    const created = await http()
      .post('/api/vouchers')
      .set('Authorization', `Bearer ${localAToken}`)
      .send(voucherBody({ code: `loc-${suffix}`, name: 'Voucher nội bộ A', usageLimit: 5 }));
    expect(created.status).toBe(201);
    expect(created.body.data.voucher.code).toBe(`LOC-${suffix}`);
    expect(created.body.data.voucher.branchId).toBe(branchAId);
    const createdId = created.body.data.voucher.id as string;
    const createdAudit = await prisma.auditLog.findFirst({
      where: { entity: 'Voucher', entityId: createdId, action: 'VOUCHER_CREATED' },
    });
    expect(createdAudit?.afterJson).toMatchObject({ code: `LOC-${suffix}`, branchId: branchAId });

    const updated = await http()
      .put(`/api/vouchers/${createdId}`)
      .set('Authorization', `Bearer ${localAToken}`)
      .send({ name: 'Voucher nội bộ A đã sửa', usageLimit: 8 });
    expect(updated.status).toBe(200);
    expect(updated.body.data.voucher.name).toBe('Voucher nội bộ A đã sửa');
    expect(updated.body.data.voucher.usageLimit).toBe(8);
    const updatedAudit = await prisma.auditLog.findFirst({
      where: { entity: 'Voucher', entityId: createdId, action: 'VOUCHER_UPDATED' },
    });
    expect(updatedAudit?.beforeJson).toMatchObject({ usageLimit: 5 });
    expect(updatedAudit?.afterJson).toMatchObject({ usageLimit: 8 });

    await prisma.voucher.update({ where: { id: createdId }, data: { usedCount: 3 } });
    const belowUsed = await http()
      .put(`/api/vouchers/${createdId}`)
      .set('Authorization', `Bearer ${localAToken}`)
      .send({ usageLimit: 2 });
    expect(belowUsed.status).toBe(409);
    expect(belowUsed.body.error.code).toBe('VOUCHER_USAGE_LIMIT_BELOW_USED');

    const deleted = await http().delete(`/api/vouchers/${createdId}`).set('Authorization', `Bearer ${localAToken}`);
    expect(deleted.status).toBe(200);
    const deletedAudit = await prisma.auditLog.findFirst({
      where: { entity: 'Voucher', entityId: createdId, action: 'VOUCHER_DELETED' },
    });
    expect(deletedAudit?.beforeJson).toMatchObject({ code: `LOC-${suffix}` });
  });

  it('validate mã theo hạn/lượt/chi nhánh/khóa, tính giảm giá phía server và không tin discountAmount client', async () => {
    expect(
      (await http().post('/api/vouchers/validate').send({ code: `BRA-${suffix}`, subtotal: 5000000 })).status,
    ).toBe(401);
    expect(
      (
        await http()
          .post('/api/vouchers/validate')
          .set('Authorization', `Bearer ${financeViewToken}`)
          .send({ code: `BRA-${suffix}`, subtotal: 5000000 })
      ).status,
    ).toBe(403);

    const valid = await http()
      .post('/api/vouchers/validate')
      .set('Authorization', `Bearer ${crmToken}`)
      .send({ code: `BRA-${suffix}`, subtotal: 5000000, courseId: courseAId, discountAmount: 9999999 });
    expect(valid.status).toBe(200);
    expect(valid.body.data.subtotal).toBe('5000000');
    expect(valid.body.data.discountAmount).toBe('300000');
    expect(valid.body.data.finalAmount).toBe('4700000');
    expect(valid.body.data.remainingUses).toBe(5);
    const unchanged = await prisma.voucher.findUnique({ where: { id: branchAVoucherId }, select: { usedCount: true } });
    expect(unchanged?.usedCount).toBe(0);

    const enrollValid = await http()
      .post('/api/vouchers/validate')
      .set('Authorization', `Bearer ${enrollToken}`)
      .send({ code: `BRA-${suffix}`, subtotal: 5000000, courseId: courseAId });
    expect(enrollValid.status).toBe(200);

    const wrongCourse = await http()
      .post('/api/vouchers/validate')
      .set('Authorization', `Bearer ${crmToken}`)
      .send({ code: `BRA-${suffix}`, subtotal: 5000000, courseId: courseBId });
    expect(wrongCourse.status).toBe(400);
    expect(wrongCourse.body.error.code).toBe('VOUCHER_COURSE_MISMATCH');

    const wrongBranch = await http()
      .post('/api/vouchers/validate')
      .set('Authorization', `Bearer ${chainToken}`)
      .send({ code: `BRA-${suffix}`, subtotal: 5000000, branchId: branchBId, courseId: courseAId });
    expect(wrongBranch.status).toBe(400);
    expect(wrongBranch.body.error.code).toBe('VOUCHER_BRANCH_MISMATCH');

    const crossBranchCaller = await http()
      .post('/api/vouchers/validate')
      .set('Authorization', `Bearer ${enrollToken}`)
      .send({ code: `BRA-${suffix}`, subtotal: 5000000, branchId: branchBId, courseId: courseAId });
    expect(crossBranchCaller.status).toBe(403);

    const minOrder = await http()
      .post('/api/vouchers/validate')
      .set('Authorization', `Bearer ${crmToken}`)
      .send({ code: `BRA-${suffix}`, subtotal: 500000, courseId: courseAId });
    expect(minOrder.status).toBe(400);
    expect(minOrder.body.error.code).toBe('VOUCHER_MIN_ORDER_NOT_MET');

    const roundingCreate = await http()
      .post('/api/vouchers')
      .set('Authorization', `Bearer ${chainToken}`)
      .send(voucherBody({ code: `RND-${suffix}`, discountType: 'PERCENT', discountValue: 10 }));
    expect(roundingCreate.status).toBe(201);
    const rounding = await http()
      .post('/api/vouchers/validate')
      .set('Authorization', `Bearer ${chainToken}`)
      .send({ code: `RND-${suffix}`, subtotal: 1234565 });
    expect(rounding.status).toBe(200);
    expect(rounding.body.data.discountAmount).toBe('123457');
    expect(rounding.body.data.finalAmount).toBe('1111108');

    const fixedCreate = await http()
      .post('/api/vouchers')
      .set('Authorization', `Bearer ${localAToken}`)
      .send(
        voucherBody({
          code: `FIX-${suffix}`,
          discountType: 'FIXED_AMOUNT',
          discountValue: 500000,
          branchId: branchAId,
        }),
      );
    expect(fixedCreate.status).toBe(201);
    const cappedBySubtotal = await http()
      .post('/api/vouchers/validate')
      .set('Authorization', `Bearer ${localAToken}`)
      .send({ code: `FIX-${suffix}`, subtotal: 300000 });
    expect(cappedBySubtotal.status).toBe(200);
    expect(cappedBySubtotal.body.data.discountAmount).toBe('300000');
    expect(cappedBySubtotal.body.data.finalAmount).toBe('0');

    const expiredCreate = await http()
      .post('/api/vouchers')
      .set('Authorization', `Bearer ${chainToken}`)
      .send(voucherBody({ code: `EXP-${suffix}`, startsAt: nearPast, endsAt: past }));
    const expired = await http()
      .post('/api/vouchers/validate')
      .set('Authorization', `Bearer ${chainToken}`)
      .send({ code: `EXP-${suffix}`, subtotal: 1000000 });
    expect(expired.status).toBe(400);
    expect(expired.body.error.code).toBe('VOUCHER_EXPIRED');

    await http()
      .post('/api/vouchers')
      .set('Authorization', `Bearer ${chainToken}`)
      .send(voucherBody({ code: `SOON-${suffix}`, startsAt: tomorrow, endsAt: nextWeek }));
    const notStarted = await http()
      .post('/api/vouchers/validate')
      .set('Authorization', `Bearer ${chainToken}`)
      .send({ code: `SOON-${suffix}`, subtotal: 1000000 });
    expect(notStarted.status).toBe(400);
    expect(notStarted.body.error.code).toBe('VOUCHER_NOT_STARTED');

    await http()
      .post('/api/vouchers')
      .set('Authorization', `Bearer ${chainToken}`)
      .send(voucherBody({ code: `OFF-${suffix}`, isActive: false }));
    const inactive = await http()
      .post('/api/vouchers/validate')
      .set('Authorization', `Bearer ${chainToken}`)
      .send({ code: `OFF-${suffix}`, subtotal: 1000000 });
    expect(inactive.status).toBe(400);
    expect(inactive.body.error.code).toBe('VOUCHER_INACTIVE');

    const exhaustedCreate = await http()
      .post('/api/vouchers')
      .set('Authorization', `Bearer ${chainToken}`)
      .send(voucherBody({ code: `EXH-${suffix}`, usageLimit: 1 }));
    expect(exhaustedCreate.status).toBe(201);
    await prisma.voucher.update({ where: { id: exhaustedCreate.body.data.voucher.id }, data: { usedCount: 1 } });
    const exhausted = await http()
      .post('/api/vouchers/validate')
      .set('Authorization', `Bearer ${chainToken}`)
      .send({ code: `EXH-${suffix}`, subtotal: 1000000 });
    expect(exhausted.status).toBe(409);
    expect(exhausted.body.error.code).toBe('VOUCHER_USAGE_LIMIT_REACHED');
    void expiredCreate;
  });

  it('redeem trừ lượt nguyên tử, ghi AuditLog và chặn race 2 request tranh lượt cuối', async () => {
    const redeemCreate = await http()
      .post('/api/vouchers')
      .set('Authorization', `Bearer ${chainToken}`)
      .send(voucherBody({ code: `RED-${suffix}`, discountType: 'PERCENT', discountValue: 10, usageLimit: 2 }));
    expect(redeemCreate.status).toBe(201);
    const redeemId = redeemCreate.body.data.voucher.id as string;

    const first = await http()
      .post('/api/vouchers/redeem')
      .set('Authorization', `Bearer ${chainToken}`)
      .send({ code: `RED-${suffix}`, subtotal: 1000000 });
    expect(first.status).toBe(200);
    expect(first.body.data.discountAmount).toBe('100000');
    expect(first.body.data.finalAmount).toBe('900000');
    expect(first.body.data.remainingUses).toBe(1);

    const second = await http()
      .post('/api/vouchers/redeem')
      .set('Authorization', `Bearer ${enrollToken}`)
      .send({ code: `RED-${suffix}`, subtotal: 1000000 });
    expect(second.status).toBe(200);
    expect(second.body.data.remainingUses).toBe(0);

    const third = await http()
      .post('/api/vouchers/redeem')
      .set('Authorization', `Bearer ${chainToken}`)
      .send({ code: `RED-${suffix}`, subtotal: 1000000 });
    expect(third.status).toBe(409);
    expect(third.body.error.code).toBe('VOUCHER_USAGE_LIMIT_REACHED');

    const stored = await prisma.voucher.findUnique({ where: { id: redeemId }, select: { usedCount: true } });
    expect(stored?.usedCount).toBe(2);
    const audits = await prisma.auditLog.findMany({
      where: { entity: 'Voucher', entityId: redeemId, action: 'VOUCHER_REDEEMED' },
      orderBy: { createdAt: 'asc' },
    });
    expect(audits).toHaveLength(2);
    expect(audits[0]?.beforeJson).toMatchObject({ usedCount: 0 });
    expect(audits[0]?.afterJson).toMatchObject({ usedCount: 1, discountAmount: '100000', code: `RED-${suffix}` });

    const raceCreate = await http()
      .post('/api/vouchers')
      .set('Authorization', `Bearer ${chainToken}`)
      .send(voucherBody({ code: `RACE-${suffix}`, discountType: 'PERCENT', discountValue: 20, usageLimit: 1 }));
    expect(raceCreate.status).toBe(201);
    const raceId = raceCreate.body.data.voucher.id as string;

    const [raceA, raceB] = await Promise.all([
      http()
        .post('/api/vouchers/redeem')
        .set('Authorization', `Bearer ${enrollToken}`)
        .send({ code: `RACE-${suffix}`, subtotal: 2000000 }),
      http()
        .post('/api/vouchers/redeem')
        .set('Authorization', `Bearer ${enrollToken}`)
        .send({ code: `RACE-${suffix}`, subtotal: 2000000 }),
    ]);
    const statuses = [raceA.status, raceB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);
    const loser = raceA.status === 200 ? raceB : raceA;
    expect(loser.body.error.code).toBe('VOUCHER_USAGE_LIMIT_REACHED');
    const winner = raceA.status === 200 ? raceA : raceB;
    expect(winner.body.data.discountAmount).toBe('400000');
    expect(winner.body.data.remainingUses).toBe(0);

    const raceStored = await prisma.voucher.findUnique({ where: { id: raceId }, select: { usedCount: true } });
    expect(raceStored?.usedCount).toBe(1);
    const raceAudits = await prisma.auditLog.findMany({
      where: { entity: 'Voucher', entityId: raceId, action: 'VOUCHER_REDEEMED' },
    });
    expect(raceAudits).toHaveLength(1);
  });
});
