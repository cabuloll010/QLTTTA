import bcrypt from 'bcrypt';
import express from 'express';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';
import { errorHandler, notFoundHandler } from '../src/middlewares/errorHandler';
import { authenticate } from '../src/middlewares/auth';
import { requirePermission } from '../src/middlewares/rbac';
import { scopeGuard } from '../src/middlewares/scopeGuard';
import { hashToken } from '../src/modules/auth/token';
import { generateTotpCode } from '../src/modules/auth/totp';

const api = createApp();
const password = 'TestPassword!2026';

let testProtectedApp: express.Express;
let branchId = '';
let ownedResourceId = '';
let foreignResourceId = '';
let counselorEmail = '';
let counselorId = '';
let counselorToken = '';
let noRoleEmail = '';
let noRoleId = '';
let readPermission = '';
let twoFactorUserId = '';

function cookiePair(response: request.Response): string {
  const cookies = (response.headers['set-cookie'] as unknown as string[] | undefined) ?? [];
  const raw = cookies.find((value) => value.startsWith('meridian_refresh_token='));
  if (!raw) throw new Error('Thiếu cookie refresh token');
  return raw.split(';')[0];
}

function rawTokenFromCookie(pair: string): string {
  return decodeURIComponent(pair.slice(pair.indexOf('=') + 1));
}

async function createTestUser(input: {
  email: string;
  branchId: string | null;
  roleCode: string | null;
}): Promise<string> {
  const role = input.roleCode
    ? await prisma.role.findUniqueOrThrow({ where: { code: input.roleCode } })
    : null;
  const user = await prisma.user.create({
    data: {
      email: input.email,
      fullName: 'Tài khoản kiểm thử Auth',
      passwordHash: await bcrypt.hash(password, 10),
      branchId: input.branchId,
      ...(role ? { userRoles: { create: [{ roleId: role.id }] } } : {}),
    },
  });
  return user.id;
}

// Mỗi lần chạy test dùng một IP riêng qua X-Forwarded-For để bộ đếm rate limit Redis
// không đụng tới IP thật của môi trường dev và không bị 429 giữa các lần chạy.
const testIp = `10.${Math.floor(Math.random() * 250) + 1}.${Math.floor(Math.random() * 250) + 1}.${Math.floor(Math.random() * 250) + 1}`;

/** Gửi request với IP riêng cho test để rate limit tách biệt khỏi IP thật. */
function http(app: express.Express) {
  return {
    get: (url: string) => request(app).get(url).set('X-Forwarded-For', testIp),
    post: (url: string) => request(app).post(url).set('X-Forwarded-For', testIp),
  };
}

beforeAll(async () => {
  const branch = await prisma.branch.findFirstOrThrow();
  branchId = branch.id;

  const counselorRole = await prisma.role.findUniqueOrThrow({ where: { code: 'COUNSELOR' } });
  const grants = await prisma.rolePermission.findMany({
    where: { roleId: counselorRole.id },
    select: { permission: { select: { code: true } } },
  });
  readPermission =
    grants.map((grant) => grant.permission.code).find((code) => code.startsWith('crm.')) ?? 'crm.view';

  counselorEmail = `auth-test-${randomUUID()}@example.invalid`;
  counselorId = await createTestUser({ email: counselorEmail, branchId, roleCode: 'COUNSELOR' });
  noRoleEmail = `no-role-${randomUUID()}@example.invalid`;
  noRoleId = await createTestUser({ email: noRoleEmail, branchId, roleCode: null });

  ownedResourceId = randomUUID();
  foreignResourceId = randomUUID();
  const foreignOwnerId = randomUUID();

  // Route kiểm thử dùng đúng các middleware thật: authenticate → requirePermission → scopeGuard.
  const app = express();
  app.get(
    '/resource/:id',
    authenticate,
    requirePermission(readPermission),
    scopeGuard(
      async (req) => ({
        ownerId: req.params.id === ownedResourceId ? counselorId : foreignOwnerId,
        branchId,
      }),
      { entity: 'TestResource', mode: 'OWNER' },
    ),
    (_req, res) => {
      res.status(200).json({ success: true });
    },
  );
  app.get(
    '/branch-resource/:id',
    authenticate,
    requirePermission(readPermission),
    scopeGuard(
      async (req) => ({
        ownerId: null,
        branchId: req.params.id === ownedResourceId ? branchId : randomUUID(),
      }),
      { entity: 'BranchTestResource', mode: 'BRANCH' },
    ),
    (_req, res) => {
      res.status(200).json({ success: true });
    },
  );
  app.use(notFoundHandler);
  app.use(errorHandler);
  testProtectedApp = app;
});

afterAll(async () => {
  // AuditLog là bất biến ở tầng DB nên không thể xóa cứng tài khoản đã phát sinh audit.
  // Dọn các dữ liệu phụ và vô hiệu hóa tài khoản kiểm thử để không ảnh hưởng môi trường local.
  const testUserIds = [counselorId, noRoleId, twoFactorUserId].filter(Boolean);
  await prisma.refreshToken.deleteMany({ where: { userId: { in: testUserIds } } });
  await prisma.user.updateMany({ where: { id: { in: testUserIds } }, data: { status: 'INACTIVE' } });
  await prisma.$disconnect();
});

describe('Auth / RBAC / scopeGuard', () => {
  it('trả 401 khi thiếu hoặc sai access token', async () => {
    const missing = await http(api).get('/api/auth/me');
    expect(missing.status).toBe(401);
    expect(missing.body).toMatchObject({
      success: false,
      error: { code: 'UNAUTHORIZED', details: [] },
    });

    const malformed = await http(api)
      .get('/api/auth/me')
      .set('Authorization', 'Bearer not-a-valid-jwt');
    expect(malformed.status).toBe(401);
  });

  it('đăng nhập thành công, đặt cookie HttpOnly và không trả trường nhạy cảm', async () => {
    const response = await http(api)
      .post('/api/auth/login')
      .send({ email: counselorEmail, password });

    expect(response.status).toBe(200);
    expect(response.body.data.accessToken).toEqual(expect.any(String));
    expect(response.body.data.user.email).toBe(counselorEmail);
    expect(response.body.data.user).not.toHaveProperty('passwordHash');
    expect(response.body.data.user).not.toHaveProperty('twoFactorSecret');
    expect(response.body.data.user).not.toHaveProperty('backupCodeHashes');
    expect(response.body.data.user.permissions).toContain(readPermission);
    expect(JSON.stringify(response.body)).not.toContain('passwordHash');

    const cookieHeader = ((response.headers['set-cookie'] as unknown as string[]) ?? []).join(';');
    expect(cookieHeader).toContain('meridian_refresh_token=');
    expect(cookieHeader).toContain('HttpOnly');
    expect(cookieHeader).toContain('SameSite=Lax');
    expect(cookieHeader).toContain('Path=/api/auth');

    counselorToken = response.body.data.accessToken as string;
  });

  it('trả 400 VALIDATION_ERROR khi dữ liệu đăng nhập sai định dạng', async () => {
    const response = await http(api)
      .post('/api/auth/login')
      .send({ email: 'khong-phai-email', password: '' });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('GET /api/auth/me trả quyền động từ DB', async () => {
    const response = await http(api)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${counselorToken}`);
    expect(response.status).toBe(200);
    expect(response.body.data.user.id).toBe(counselorId);
    expect(response.body.data.user.permissions).toContain(readPermission);
  });

  it('trả 403 theo RBAC động và ghi AuditLog AUTHZ_DENIED khi thiếu quyền', async () => {
    const login = await http(api)
      .post('/api/auth/login')
      .send({ email: noRoleEmail, password });
    expect(login.status).toBe(200);
    const token = login.body.data.accessToken as string;

    const response = await http(testProtectedApp)
      .get(`/resource/${ownedResourceId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');

    const audit = await prisma.auditLog.findFirst({
      where: { actorId: noRoleId, action: 'AUTHZ_DENIED', entityId: readPermission },
    });
    expect(audit).not.toBeNull();
    expect(audit?.ipAddress).toBeTruthy();
  });

  it('trả 403 khi truy cập tài nguyên không thuộc sở hữu (chống IDOR) và ghi AuditLog', async () => {
    const own = await http(testProtectedApp)
      .get(`/resource/${ownedResourceId}`)
      .set('Authorization', `Bearer ${counselorToken}`);
    expect(own.status).toBe(200);

    const foreign = await http(testProtectedApp)
      .get(`/resource/${foreignResourceId}`)
      .set('Authorization', `Bearer ${counselorToken}`);
    expect(foreign.status).toBe(403);
    expect(foreign.body.error.code).toBe('FORBIDDEN');

    const audit = await prisma.auditLog.findFirst({
      where: {
        actorId: counselorId,
        action: 'AUTHZ_DENIED',
        entity: 'TestResource',
        entityId: foreignResourceId,
      },
    });
    expect(audit).not.toBeNull();
  });

  it('scopeGuard chế độ BRANCH cho phép cùng chi nhánh và chặn khác chi nhánh', async () => {
    const sameBranch = await http(testProtectedApp)
      .get(`/branch-resource/${ownedResourceId}`)
      .set('Authorization', `Bearer ${counselorToken}`);
    expect(sameBranch.status).toBe(200);

    const otherBranchId = randomUUID();
    const otherBranch = await http(testProtectedApp)
      .get(`/branch-resource/${otherBranchId}`)
      .set('Authorization', `Bearer ${counselorToken}`);
    expect(otherBranch.status).toBe(403);
  });

  it('xoay vòng refresh token và thu hồi toàn bộ family khi token cũ bị dùng lại', async () => {
    const login = await http(api)
      .post('/api/auth/login')
      .send({ email: counselorEmail, password });
    expect(login.status).toBe(200);
    const firstPair = cookiePair(login);
    const firstHash = hashToken(rawTokenFromCookie(firstPair));
    const firstRecord = await prisma.refreshToken.findUniqueOrThrow({ where: { tokenHash: firstHash } });
    expect(firstRecord.revokedAt).toBeNull();

    const rotated = await http(api).post('/api/auth/refresh').set('Cookie', firstPair);
    expect(rotated.status).toBe(200);
    const secondPair = cookiePair(rotated);
    expect(secondPair).not.toBe(firstPair);
    expect(rotated.body.data.accessToken).toEqual(expect.any(String));

    const oldAfterRotate = await prisma.refreshToken.findUniqueOrThrow({ where: { id: firstRecord.id } });
    expect(oldAfterRotate.revokedAt).not.toBeNull();

    const secondHash = hashToken(rawTokenFromCookie(secondPair));
    const secondRecord = await prisma.refreshToken.findUniqueOrThrow({ where: { tokenHash: secondHash } });
    expect(secondRecord.tokenFamily).toBe(firstRecord.tokenFamily);
    expect(secondRecord.revokedAt).toBeNull();

    // Dùng lại token đã bị thu hồi → 401 và thu hồi cả family (kể cả token mới).
    const reused = await http(api).post('/api/auth/refresh').set('Cookie', firstPair);
    expect(reused.status).toBe(401);
    expect(reused.body.error.code).toBe('REFRESH_TOKEN_REUSED');

    const familyRows = await prisma.refreshToken.findMany({
      where: { tokenFamily: firstRecord.tokenFamily },
    });
    expect(familyRows.length).toBeGreaterThanOrEqual(2);
    expect(familyRows.every((row) => row.revokedAt !== null)).toBe(true);

    const reuseAudit = await prisma.auditLog.findFirst({
      where: { actorId: counselorId, action: 'REFRESH_TOKEN_REUSE', entityId: firstRecord.id },
    });
    expect(reuseAudit).not.toBeNull();
  });

  it('khóa tạm tài khoản sau đúng 5 lần sai mật khẩu liên tiếp', async () => {
    const lockedEmail = `lock-test-${randomUUID()}@example.invalid`;
    const lockedId = await createTestUser({ email: lockedEmail, branchId, roleCode: 'COUNSELOR' });

    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const response = await http(api)
        .post('/api/auth/login')
        .send({ email: lockedEmail, password: 'sai-mat-khau' });
      expect(response.status).toBe(401);
      const user = await prisma.user.findUniqueOrThrow({ where: { id: lockedId } });
      expect(user.failedLoginAttempts).toBe(attempt);
      expect(user.lockedUntil).toBeNull();
    }

    const fifth = await http(api)
      .post('/api/auth/login')
      .send({ email: lockedEmail, password: 'sai-mat-khau' });
    expect(fifth.status).toBe(423);
    expect(fifth.body.error.code).toBe('ACCOUNT_LOCKED');

    const lockedUser = await prisma.user.findUniqueOrThrow({ where: { id: lockedId } });
    expect(lockedUser.lockedUntil).not.toBeNull();
    expect(lockedUser.lockedUntil!.getTime()).toBeGreaterThan(Date.now());

    // Kể cả mật khẩu đúng vẫn bị chặn trong thời gian khóa tạm.
    const correctWhileLocked = await http(api)
      .post('/api/auth/login')
      .send({ email: lockedEmail, password });
    expect(correctWhileLocked.status).toBe(423);

    const audit = await prisma.auditLog.findFirst({
      where: { actorId: lockedId, action: 'ACCOUNT_LOCKED' },
    });
    expect(audit).not.toBeNull();

    await prisma.refreshToken.deleteMany({ where: { userId: lockedId } });
    await prisma.user.update({ where: { id: lockedId }, data: { status: 'INACTIVE' } });
  });

  it('logout thu hồi refresh token hiện tại; logout-all yêu cầu xác thực và thu hồi mọi phiên', async () => {
    const sessionA = await http(api)
      .post('/api/auth/login')
      .send({ email: counselorEmail, password });
    const sessionB = await http(api)
      .post('/api/auth/login')
      .send({ email: counselorEmail, password });
    const pairA = cookiePair(sessionA);
    const pairB = cookiePair(sessionB);
    const recordA = await prisma.refreshToken.findUniqueOrThrow({
      where: { tokenHash: hashToken(rawTokenFromCookie(pairA)) },
    });
    const recordB = await prisma.refreshToken.findUniqueOrThrow({
      where: { tokenHash: hashToken(rawTokenFromCookie(pairB)) },
    });

    const loggedOut = await http(api).post('/api/auth/logout').set('Cookie', pairA);
    expect(loggedOut.status).toBe(200);
    expect((await prisma.refreshToken.findUniqueOrThrow({ where: { id: recordA.id } })).revokedAt).not.toBeNull();
    expect((await prisma.refreshToken.findUniqueOrThrow({ where: { id: recordB.id } })).revokedAt).toBeNull();

    const withoutAuth = await http(api).post('/api/auth/logout-all');
    expect(withoutAuth.status).toBe(401);

    const logoutAll = await http(api)
      .post('/api/auth/logout-all')
      .set('Authorization', `Bearer ${counselorToken}`);
    expect(logoutAll.status).toBe(200);
    expect(logoutAll.body.data.loggedOutAll).toBe(true);

    const remaining = await prisma.refreshToken.findMany({
      where: { userId: counselorId, revokedAt: null },
    });
    expect(remaining).toHaveLength(0);
  });
});

describe('Xác thực 2 lớp TOTP (1.2)', () => {
  const twoFactorEmail = `2fa-test-${randomUUID()}@example.invalid`;
  let accessToken = '';
  let secret = '';
  let backupCodes: string[] = [];

  /** Mã TOTP ở bước thời gian lệch `offsetSeconds` để tránh bị chặn phát lại trong cùng 30 giây. */
  const codeAt = (offsetSeconds: number): string =>
    generateTotpCode(secret, Math.floor(Date.now() / 1000) + offsetSeconds);
  const wrongCodeAt = (offsetSeconds: number): string => {
    const good = codeAt(offsetSeconds);
    return good === '000000' ? '000001' : '000000';
  };

  it('chưa bật 2FA: setup trả secret + otpauth URI, không lộ hash/secret ở /me', async () => {
    twoFactorUserId = await createTestUser({ email: twoFactorEmail, branchId, roleCode: 'COUNSELOR' });
    const login = await http(api).post('/api/auth/login').send({ email: twoFactorEmail, password });
    expect(login.status).toBe(200);
    expect(login.body.data.requiresTwoFactor).toBeUndefined();
    accessToken = login.body.data.accessToken as string;

    const unauth = await http(api).post('/api/auth/2fa/setup');
    expect(unauth.status).toBe(401);

    const setup = await http(api).post('/api/auth/2fa/setup').set('Authorization', `Bearer ${accessToken}`);
    expect(setup.status).toBe(200);
    expect(setup.body.data.secret).toMatch(/^[A-Z2-7]+$/);
    expect(setup.body.data.otpauthUri).toMatch(/^otpauth:\/\/totp\//);
    secret = setup.body.data.secret as string;

    const me = await http(api).get('/api/auth/me').set('Authorization', `Bearer ${accessToken}`);
    expect(me.body.data.user).not.toHaveProperty('twoFactorSecret');
    expect(me.body.data.user).not.toHaveProperty('backupCodeHashes');

    const status = await http(api).get('/api/auth/2fa/status').set('Authorization', `Bearer ${accessToken}`);
    expect(status.body.data).toEqual({ enabled: false, backupCodesRemaining: 0 });
  });

  it('xác nhận mã sai bị từ chối; mã đúng bật 2FA và trả 8 mã dự phòng một lần', async () => {
    const wrong = await http(api)
      .post('/api/auth/2fa/enable')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ code: wrongCodeAt(60) });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.code).toBe('TWO_FACTOR_CODE_INVALID');

    const enable = await http(api)
      .post('/api/auth/2fa/enable')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ code: codeAt(0) });
    expect(enable.status).toBe(200);
    expect(enable.body.data.enabled).toBe(true);
    backupCodes = enable.body.data.backupCodes as string[];
    expect(backupCodes).toHaveLength(8);
    for (const code of backupCodes) expect(code).toMatch(/^[0-9A-F]{5}-[0-9A-F]{5}$/);

    const dbUser = await prisma.user.findUniqueOrThrow({ where: { id: twoFactorUserId } });
    expect(dbUser.twoFactorEnabled).toBe(true);
    expect(dbUser.backupCodeHashes).toHaveLength(8);
    for (const hash of dbUser.backupCodeHashes) {
      expect(hash).toMatch(/^\$2[aby]\$/);
      expect(backupCodes).not.toContain(hash);
    }

    const again = await http(api)
      .post('/api/auth/2fa/enable')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ code: codeAt(0) });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('TWO_FACTOR_ALREADY_ENABLED');

    const status = await http(api).get('/api/auth/2fa/status').set('Authorization', `Bearer ${accessToken}`);
    expect(status.body.data).toEqual({ enabled: true, backupCodesRemaining: 8 });
    expect(JSON.stringify(status.body)).not.toContain(secret);

    const audit = await prisma.auditLog.findFirst({ where: { actorId: twoFactorUserId, action: '2FA_ENABLED' } });
    expect(audit).not.toBeNull();
    expect(JSON.stringify(audit?.afterJson ?? {})).not.toContain(secret);
  });

  it('đăng nhập khi bật 2FA chỉ trả challenge, không cấp access/refresh token', async () => {
    const login = await http(api).post('/api/auth/login').send({ email: twoFactorEmail, password });
    expect(login.status).toBe(200);
    expect(login.body.data.requiresTwoFactor).toBe(true);
    expect(login.body.data.challengeToken).toEqual(expect.any(String));
    expect(login.body.data.accessToken).toBeUndefined();
    const setCookie = ((login.headers['set-cookie'] as unknown as string[]) ?? []).join(';');
    expect(setCookie).not.toContain('meridian_refresh_token=');
  });

  it('mã TOTP sai bị từ chối và ghi audit 2FA_VERIFY_FAILED', async () => {
    const login = await http(api).post('/api/auth/login').send({ email: twoFactorEmail, password });
    const challengeToken = login.body.data.challengeToken as string;
    const bad = await http(api)
      .post('/api/auth/2fa/verify-login')
      .send({ challengeToken, code: wrongCodeAt(90) });
    expect(bad.status).toBe(401);
    expect(bad.body.error.code).toBe('TWO_FACTOR_CODE_INVALID');
    const audit = await prisma.auditLog.findFirst({
      where: { actorId: twoFactorUserId, action: '2FA_VERIFY_FAILED' },
    });
    expect(audit).not.toBeNull();
  });

  it('chặn phát lại: cùng một mã TOTP không dùng được hai lần trong cùng bước thời gian', async () => {
    const first = await http(api).post('/api/auth/login').send({ email: twoFactorEmail, password });
    const code = codeAt(0);
    const ok = await http(api)
      .post('/api/auth/2fa/verify-login')
      .send({ challengeToken: first.body.data.challengeToken, code });
    expect(ok.status).toBe(200);
    expect(ok.body.data.accessToken).toEqual(expect.any(String));
    const cookie = ((ok.headers['set-cookie'] as unknown as string[]) ?? []).join(';');
    expect(cookie).toContain('meridian_refresh_token=');

    const second = await http(api).post('/api/auth/login').send({ email: twoFactorEmail, password });
    const replay = await http(api)
      .post('/api/auth/2fa/verify-login')
      .send({ challengeToken: second.body.data.challengeToken, code });
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe('TWO_FACTOR_CODE_INVALID');
  });

  it('challenge bị khóa sau 5 lần sai (lần thứ 6 trả 429)', async () => {
    const login = await http(api).post('/api/auth/login').send({ email: twoFactorEmail, password });
    const challengeToken = login.body.data.challengeToken as string;
    for (let i = 1; i <= 5; i += 1) {
      const res = await http(api)
        .post('/api/auth/2fa/verify-login')
        .send({ challengeToken, code: wrongCodeAt(120) });
      expect(res.status).toBe(401);
    }
    const sixth = await http(api)
      .post('/api/auth/2fa/verify-login')
      .send({ challengeToken, code: codeAt(-30) });
    expect(sixth.status).toBe(429);
    expect(sixth.body.error.code).toBe('TWO_FACTOR_LOCKED');
  });

  it('challenge giả hoặc hỏng bị từ chối', async () => {
    const res = await http(api)
      .post('/api/auth/2fa/verify-login')
      .send({ challengeToken: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.invalid', code: '123456' });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('TWO_FACTOR_CHALLENGE_INVALID');
  });

  it('mã dự phòng dùng được đúng một lần và bị xóa hash sau khi dùng', async () => {
    const login = await http(api).post('/api/auth/login').send({ email: twoFactorEmail, password });
    const ok = await http(api)
      .post('/api/auth/2fa/verify-login')
      .send({ challengeToken: login.body.data.challengeToken, code: backupCodes[0] });
    expect(ok.status).toBe(200);
    expect(ok.body.data.accessToken).toEqual(expect.any(String));

    const status = await http(api).get('/api/auth/2fa/status').set('Authorization', `Bearer ${ok.body.data.accessToken}`);
    expect(status.body.data.backupCodesRemaining).toBe(7);

    const again = await http(api).post('/api/auth/login').send({ email: twoFactorEmail, password });
    const reused = await http(api)
      .post('/api/auth/2fa/verify-login')
      .send({ challengeToken: again.body.data.challengeToken, code: backupCodes[0] });
    expect(reused.status).toBe(401);
    expect(reused.body.error.code).toBe('TWO_FACTOR_CODE_INVALID');

    const audit = await prisma.auditLog.findFirst({ where: { actorId: twoFactorUserId, action: 'BACKUP_CODE_USED' } });
    expect(audit).not.toBeNull();
    expect(JSON.stringify(audit?.afterJson ?? {})).not.toContain(backupCodes[0]);
  });

  it('tắt 2FA: sai mật khẩu hoặc sai mã bị chặn; đúng thì tắt, thu hồi phiên và ghi audit', async () => {
    const login = await http(api).post('/api/auth/login').send({ email: twoFactorEmail, password });
    const session = await http(api)
      .post('/api/auth/2fa/verify-login')
      .send({ challengeToken: login.body.data.challengeToken, code: backupCodes[1] });
    const token = session.body.data.accessToken as string;

    const wrongPassword = await http(api)
      .post('/api/auth/2fa/disable')
      .set('Authorization', `Bearer ${token}`)
      .send({ password: 'sai-mat-khau', code: codeAt(0) });
    expect(wrongPassword.status).toBe(401);

    const wrongCode = await http(api)
      .post('/api/auth/2fa/disable')
      .set('Authorization', `Bearer ${token}`)
      .send({ password, code: wrongCodeAt(150) });
    expect(wrongCode.status).toBe(400);
    expect(wrongCode.body.error.code).toBe('TWO_FACTOR_CODE_INVALID');

    const disabled = await http(api)
      .post('/api/auth/2fa/disable')
      .set('Authorization', `Bearer ${token}`)
      .send({ password, code: codeAt(0) });
    expect(disabled.status).toBe(200);

    const dbUser = await prisma.user.findUniqueOrThrow({ where: { id: twoFactorUserId } });
    expect(dbUser.twoFactorEnabled).toBe(false);
    expect(dbUser.twoFactorSecret).toBeNull();
    expect(dbUser.backupCodeHashes).toHaveLength(0);

    const active = await prisma.refreshToken.count({ where: { userId: twoFactorUserId, revokedAt: null } });
    expect(active).toBe(0);

    const audit = await prisma.auditLog.findFirst({ where: { actorId: twoFactorUserId, action: '2FA_DISABLED' } });
    expect(audit).not.toBeNull();

    // Sau khi tắt, đăng nhập thường không còn yêu cầu challenge.
    const plain = await http(api).post('/api/auth/login').send({ email: twoFactorEmail, password });
    expect(plain.status).toBe(200);
    expect(plain.body.data.accessToken).toEqual(expect.any(String));
    expect(plain.body.data.requiresTwoFactor).toBeUndefined();
  });

  it('tắt 2FA khi chưa bật trả 409', async () => {
    const login = await http(api).post('/api/auth/login').send({ email: twoFactorEmail, password });
    const res = await http(api)
      .post('/api/auth/2fa/disable')
      .set('Authorization', `Bearer ${login.body.data.accessToken as string}`)
      .send({ password, code: 'invalid' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('TWO_FACTOR_NOT_ENABLED');
  });
});
