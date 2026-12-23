import bcrypt from 'bcrypt';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';

// Kiểm thử đổi mật khẩu và trường phone trong /me. Dùng tài khoản tạm riêng, không đụng tài khoản demo.
const api = createApp();
const oldPassword = 'OldPassword!2026';
const newPassword = 'NewPassword!2026';
const key = randomUUID().slice(0, 8);
const email = `change-pw-${key}@example.invalid`;
const phone = `0900${Math.floor(100000 + Math.random() * 899999)}`;
const testIp = () => `10.${Math.floor(Math.random() * 250) + 1}.${Math.floor(Math.random() * 250) + 1}.${Math.floor(Math.random() * 250) + 1}`;

let userId = '';
let branchId = '';

async function login(pw: string, ip = testIp()) {
  return request(api).post('/api/auth/login').set('X-Forwarded-For', ip).send({ email, password: pw });
}

beforeAll(async () => {
  expect(process.env.DATABASE_URL ?? '').toContain('meridian_erp_e2e');
  const branch = await prisma.branch.findFirstOrThrow();
  branchId = branch.id;
  const user = await prisma.user.create({
    data: { email, fullName: `Học viên đổi mật khẩu ${key}`, phone, passwordHash: await bcrypt.hash(oldPassword, 10), branchId },
  });
  userId = user.id;
});

afterAll(async () => {
  await prisma.refreshToken.deleteMany({ where: { userId } });
  await prisma.user.updateMany({ where: { id: userId }, data: { status: 'INACTIVE' } });
});

describe('POST /api/auth/change-password', () => {
  it('trả 401 khi chưa đăng nhập', async () => {
    const res = await request(api).post('/api/auth/change-password').set('X-Forwarded-For', testIp())
      .send({ currentPassword: oldPassword, newPassword });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('trả 400 khi sai mật khẩu hiện tại và ghi AuditLog PASSWORD_CHANGE_FAILED', async () => {
    const login1 = await login(oldPassword);
    const token = login1.body.data.accessToken as string;
    const res = await request(api).post('/api/auth/change-password').set('Authorization', `Bearer ${token}`).set('X-Forwarded-For', testIp())
      .send({ currentPassword: 'WrongPassword!2026', newPassword });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_CURRENT_PASSWORD');
    const audit = await prisma.auditLog.findFirst({ where: { actorId: userId, action: 'PASSWORD_CHANGE_FAILED' } });
    expect(audit).not.toBeNull();
  });

  it('trả 400 VALIDATION_ERROR khi mật khẩu mới yếu hoặc trùng mật khẩu cũ', async () => {
    const token = (await login(oldPassword)).body.data.accessToken as string;
    const weak = await request(api).post('/api/auth/change-password').set('Authorization', `Bearer ${token}`).set('X-Forwarded-For', testIp())
      .send({ currentPassword: oldPassword, newPassword: 'short1A' });
    expect(weak.status).toBe(400);
    expect(weak.body.error.code).toBe('VALIDATION_ERROR');

    const noDigit = await request(api).post('/api/auth/change-password').set('Authorization', `Bearer ${token}`).set('X-Forwarded-For', testIp())
      .send({ currentPassword: oldPassword, newPassword: 'NoDigitsHere!' });
    expect(noDigit.status).toBe(400);
    expect(noDigit.body.error.code).toBe('VALIDATION_ERROR');

    const same = await request(api).post('/api/auth/change-password').set('Authorization', `Bearer ${token}`).set('X-Forwarded-For', testIp())
      .send({ currentPassword: oldPassword, newPassword: oldPassword });
    expect(same.status).toBe(400);
    expect(same.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('đổi thành công: hash mới bcrypt, thu hồi refresh token khác, ghi AuditLog PASSWORD_CHANGED', async () => {
    const dev1 = await login(oldPassword);
    const dev2 = await login(oldPassword);
    expect(dev1.status).toBe(200);
    expect(dev2.status).toBe(200);
    const token = dev1.body.data.accessToken as string;

    const res = await request(api).post('/api/auth/change-password').set('Authorization', `Bearer ${token}`).set('X-Forwarded-For', testIp())
      .send({ currentPassword: oldPassword, newPassword });
    expect(res.status).toBe(200);
    expect(res.body.data.changed).toBe(true);
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');

    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { passwordHash: true } });
    expect(user.passwordHash).not.toBe(oldPassword);
    expect(await bcrypt.compare(newPassword, user.passwordHash)).toBe(true);
    expect(await bcrypt.compare(oldPassword, user.passwordHash)).toBe(false);
    // Cost >= 10 (hash bcrypt có dạng $2b$10$...)
    expect(Number(user.passwordHash.split('$')[2])).toBeGreaterThanOrEqual(10);

    const active = await prisma.refreshToken.count({ where: { userId, revokedAt: null } });
    expect(active).toBe(0);

    const audit = await prisma.auditLog.findFirst({ where: { actorId: userId, action: 'PASSWORD_CHANGED' } });
    expect(audit).not.toBeNull();
    expect(JSON.stringify(audit?.afterJson ?? {})).not.toContain('passwordHash');

    // Mật khẩu cũ không còn đăng nhập được; mật khẩu mới thì được.
    expect((await login(oldPassword)).status).toBe(401);
    expect((await login(newPassword)).status).toBe(200);
  });
});

describe('GET /api/auth/me — trường phone an toàn', () => {
  it('trả phone của chính chủ nhưng không lộ passwordHash / twoFactorSecret / backupCodeHashes', async () => {
    const token = (await login(newPassword)).body.data.accessToken as string;
    const res = await request(api).get('/api/auth/me').set('Authorization', `Bearer ${token}`).set('X-Forwarded-For', testIp());
    expect(res.status).toBe(200);
    expect(res.body.data.user.phone).toBe(phone);
    expect(res.body.data.user).not.toHaveProperty('passwordHash');
    expect(res.body.data.user).not.toHaveProperty('twoFactorSecret');
    expect(res.body.data.user).not.toHaveProperty('backupCodeHashes');
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');
  });
});
