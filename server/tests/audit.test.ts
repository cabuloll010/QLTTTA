import bcrypt from 'bcrypt';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';

const api = createApp();
const password = 'TestPassword!2026';
const suffix = randomUUID().slice(0, 8).toUpperCase();
const testIp = `10.${Math.floor(Math.random() * 250) + 1}.${Math.floor(Math.random() * 250) + 1}.${Math.floor(Math.random() * 250) + 1}`;

function http() {
  return {
    get: (url: string) => request(api).get(url).set('X-Forwarded-For', testIp),
    post: (url: string) => request(api).post(url).set('X-Forwarded-For', testIp),
    put: (url: string) => request(api).put(url).set('X-Forwarded-For', testIp),
    patch: (url: string) => request(api).patch(url).set('X-Forwarded-For', testIp),
    delete: (url: string) => request(api).delete(url).set('X-Forwarded-For', testIp),
  };
}

async function login(email: string): Promise<{ token: string; cookie: string }> {
  const res = await http().post('/api/auth/login').send({ email, password });
  if (res.status !== 200 || !res.body.data?.accessToken) {
    throw new Error(`Không đăng nhập được ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  }
  const cookies = (res.headers['set-cookie'] as unknown as string[] | undefined) ?? [];
  const raw = cookies.find((c) => c.startsWith('meridian_refresh_token=')) ?? '';
  return { token: res.body.data.accessToken as string, cookie: raw.split(';')[0] };
}

const userIds: string[] = [];
const roleIds: string[] = [];
let superAdminEmail = '';
let superAdminId = '';
let superAdminToken = '';
let superAdminSessionId = '';
let viewerEmail = '';
let viewerId = '';
let viewerToken = '';
let viewerSessionId = '';
let otherEmail = '';
let otherId = '';
let otherToken = '';
let otherSessionId = '';

async function createUser(email: string, roleCode: string): Promise<string> {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
  const user = await prisma.user.create({
    data: {
      email,
      fullName: 'Tài khoản kiểm thử Audit',
      passwordHash: await bcrypt.hash(password, 10),
      userRoles: { create: [{ roleId: role.id }] },
    },
  });
  userIds.push(user.id);
  return user.id;
}

async function sessionIdFromCookie(cookie: string): Promise<string> {
  const { hashToken } = await import('../src/modules/auth/token');
  const raw = decodeURIComponent(cookie.slice(cookie.indexOf('=') + 1));
  const row = await prisma.refreshToken.findUniqueOrThrow({ where: { tokenHash: hashToken(raw) } });
  return row.id;
}

beforeAll(async () => {
  // Tạo role audit.view (không phải SUPER_ADMIN) để kiểm tra phân quyền phiên người khác.
  const auditViewRole = await prisma.role.create({
    data: {
      code: `TEST_AUD_VIEW_${suffix}`,
      name: 'Kiểm thử xem audit',
      isSystem: false,
      rolePermissions: {
        create: [{ permissionId: (await prisma.permission.findUniqueOrThrow({ where: { code: 'audit.view' } })).id }],
      },
    },
  });
  roleIds.push(auditViewRole.id);

  superAdminEmail = `audit-super-${randomUUID()}@example.invalid`;
  superAdminId = await createUser(superAdminEmail, 'SUPER_ADMIN');
  viewerEmail = `audit-viewer-${randomUUID()}@example.invalid`;
  viewerId = await createUser(viewerEmail, auditViewRole.code);
  otherEmail = `audit-other-${randomUUID()}@example.invalid`;
  otherId = await createUser(otherEmail, 'COUNSELOR');

  const superLogin = await login(superAdminEmail);
  superAdminToken = superLogin.token;
  superAdminSessionId = await sessionIdFromCookie(superLogin.cookie);
  const viewerLogin = await login(viewerEmail);
  viewerToken = viewerLogin.token;
  viewerSessionId = await sessionIdFromCookie(viewerLogin.cookie);
  const otherLogin = await login(otherEmail);
  otherToken = otherLogin.token;
  otherSessionId = await sessionIdFromCookie(otherLogin.cookie);
});

afterAll(async () => {
  const ids = [...new Set([...userIds, superAdminId, viewerId, otherId])];
  await prisma.refreshToken.deleteMany({ where: { userId: { in: ids } } });
  await prisma.userRole.deleteMany({ where: { userId: { in: ids } } });
  await prisma.user.updateMany({ where: { id: { in: ids } }, data: { status: 'INACTIVE' } });
  await prisma.role.deleteMany({ where: { id: { in: roleIds } } });
  await prisma.$disconnect();
});

describe('Audit Log viewer / An toàn & Giám sát (1.4)', () => {
  it('chặn 401 khi thiếu token và 403 khi thiếu audit.view', async () => {
    expect((await http().get('/api/audit-logs')).status).toBe(401);
    expect((await http().get('/api/audit-logs/actors')).status).toBe(401);

    // User chỉ có audit.view: đọc danh sách được, nhưng thu hồi phiên người khác bị chặn 403.
    const ownView = await http().get('/api/audit-logs').set('Authorization', `Bearer ${viewerToken}`);
    expect(ownView.status).toBe(200);
    expect(ownView.body.success).toBe(true);

    const viewerOtherSessions = await http()
      .get(`/api/audit-logs/sessions?userId=${otherId}`)
      .set('Authorization', `Bearer ${viewerToken}`);
    expect(viewerOtherSessions.status).toBe(403);

    const viewerOtherView = await http()
      .get(`/api/audit-logs/sessions?userId=${otherId}`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    // SUPER_ADMIN thấy được phiên của user khác (nhưng không lộ token/hash).
    expect(viewerOtherView.status).toBe(200);
    expect(JSON.stringify(viewerOtherView.body)).not.toContain('tokenHash');

    // User thường không có audit.view vẫn xem được phiên của chính mình.
    const otherOwnSessions = await http().get('/api/audit-logs/sessions').set('Authorization', `Bearer ${otherToken}`);
    expect(otherOwnSessions.status).toBe(200);
    const ownIds = (otherOwnSessions.body.data.sessions as Array<{ id: string }>).map((s) => s.id);
    expect(ownIds).toContain(otherSessionId);
    expect(JSON.stringify(otherOwnSessions.body)).not.toContain('tokenHash');
    expect(JSON.stringify(otherOwnSessions.body)).not.toContain('token');
  });

  it('phân trang, lọc theo actor/action/ngày và sắp xếp', async () => {
    const uniqueAction = `TEST_AUDIT_FILTER_${suffix}`;
    for (let i = 0; i < 3; i += 1) {
      await prisma.auditLog.create({
        data: {
          actorId: viewerId,
          action: uniqueAction,
          entity: 'TestEntity',
          entityId: `item-${i}`,
          afterJson: { index: i },
          ipAddress: '127.0.0.1',
          createdAt: new Date(Date.UTC(2026, 0, 10 + i)),
        },
      });
    }

    const filtered = await http()
      .get(`/api/audit-logs?action=${uniqueAction}&actorId=${viewerId}&from=2026-01-01&to=2026-01-31&limit=2&page=1&sortBy=createdAt&sortOrder=asc`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(filtered.status).toBe(200);
    expect(filtered.body.meta).toMatchObject({ page: 1, limit: 2, total: 3, totalPages: 2 });
    expect(filtered.body.data.items).toHaveLength(2);
    expect(filtered.body.data.items.map((item: { entityId: string }) => item.entityId)).toEqual(['item-0', 'item-1']);

    const page2 = await http()
      .get(`/api/audit-logs?action=${uniqueAction}&actorId=${viewerId}&limit=2&page=2&sortBy=createdAt&sortOrder=asc`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(page2.body.meta).toMatchObject({ page: 2, total: 3, totalPages: 2 });
    expect(page2.body.data.items).toHaveLength(1);
    expect(page2.body.data.items[0].entityId).toBe('item-2');

    const outOfRange = await http()
      .get(`/api/audit-logs?action=${uniqueAction}&from=2026-02-01`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(outOfRange.status).toBe(200);
    expect(outOfRange.body.meta.total).toBe(0);

    const invalidDate = await http()
      .get('/api/audit-logs?from=khong-phai-ngay')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(invalidDate.status).toBe(400);
    expect(invalidDate.body.error.code).toBe('VALIDATION_ERROR');

    const invalidRange = await http()
      .get('/api/audit-logs?from=2026-02-01&to=2026-01-01')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(invalidRange.status).toBe(400);

    const badLimit = await http()
      .get('/api/audit-logs?limit=500')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(badLimit.status).toBe(400);
  });

  it('làm sạch dữ liệu nhạy cảm trong before/after trước khi trả về', async () => {
    const action = `TEST_AUDIT_SECRET_${suffix}`;
    const rawBcrypt = await bcrypt.hash('super-secret-password', 10);
    await prisma.auditLog.create({
      data: {
        actorId: viewerId,
        action,
        entity: 'User',
        entityId: viewerId,
        beforeJson: {
          password: 'plain-secret-password',
          passwordHash: rawBcrypt,
          nested: { tokenHash: 'raw-token-hash', twoFactorSecret: 'RAW_TOTP_SECRET', keep: 'visible-before' },
          backupCodeHashes: ['RAW_BACKUP_HASH'],
          apiKey: 'RAW_API_KEY',
          safe: 'visible-before-root',
        },
        afterJson: {
          accessToken: 'RAW_ACCESS_TOKEN',
          refreshToken: 'RAW_REFRESH_TOKEN',
          secret: 'RAW_SECRET',
          safe: 'visible-after-root',
        },
        ipAddress: '127.0.0.1',
      },
    });

    const res = await http()
      .get(`/api/audit-logs?action=${action}`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(res.status).toBe(200);
    const bodyText = JSON.stringify(res.body);
    for (const leaked of [
      'super-secret-password',
      'plain-secret-password',
      'raw-token-hash',
      'RAW_TOTP_SECRET',
      'RAW_BACKUP_HASH',
      'RAW_API_KEY',
      'RAW_ACCESS_TOKEN',
      'RAW_REFRESH_TOKEN',
      'RAW_SECRET',
      rawBcrypt,
    ]) {
      expect(bodyText).not.toContain(leaked);
    }
    const item = res.body.data.items[0] as { before: Record<string, unknown>; after: Record<string, unknown> };
    expect(item.before).toMatchObject({ password: '[Đã ẩn]', passwordHash: '[Đã ẩn]', safe: 'visible-before-root' });
    expect(item.before.nested).toEqual({ tokenHash: '[Đã ẩn]', twoFactorSecret: '[Đã ẩn]', keep: 'visible-before' });
    expect(item.after).toMatchObject({ accessToken: '[Đã ẩn]', refreshToken: '[Đã ẩn]', secret: '[Đã ẩn]', safe: 'visible-after-root' });
  });

  it('API AuditLog là read-only: không có endpoint POST/PUT/PATCH/DELETE trên bản ghi', async () => {
    const log = await prisma.auditLog.findFirstOrThrow();
    for (const method of ['put', 'patch', 'delete'] as const) {
      const res = await http()[method](`/api/audit-logs/${log.id}`).set('Authorization', `Bearer ${superAdminToken}`);
      expect(res.status).toBe(404);
    }
    const post = await http().post('/api/audit-logs').set('Authorization', `Bearer ${superAdminToken}`).send({ action: 'X' });
    expect(post.status).toBe(404);
    // Bản ghi gốc không bị thay đổi bởi các request trên.
    const stillThere = await prisma.auditLog.findUniqueOrThrow({ where: { id: log.id } });
    expect(stillThere.id).toBe(log.id);
  });

  it('người dùng thường xem/ thu hồi phiên của chính họ; không thu hồi được phiên người khác', async () => {
    const own = await http().get('/api/audit-logs/sessions').set('Authorization', `Bearer ${otherToken}`);
    expect(own.status).toBe(200);
    const ownSession = (own.body.data.sessions as Array<{ id: string; status: string }>).find((s) => s.id === otherSessionId);
    expect(ownSession?.status).toBe('ACTIVE');

    const crossRevoke = await http()
      .post('/api/audit-logs/sessions/revoke')
      .set('Authorization', `Bearer ${otherToken}`)
      .send({ sessionId: viewerSessionId });
    expect(crossRevoke.status).toBe(403);
    expect(crossRevoke.body.error.code).toBe('FORBIDDEN');

    const ownRevoke = await http()
      .post('/api/audit-logs/sessions/revoke')
      .set('Authorization', `Bearer ${otherToken}`)
      .send({ sessionId: otherSessionId });
    expect(ownRevoke.status).toBe(200);
    expect(ownRevoke.body.data.revoked).toBe(true);

    const dbSession = await prisma.refreshToken.findUniqueOrThrow({ where: { id: otherSessionId } });
    expect(dbSession.revokedAt).not.toBeNull();
  });

  it('SUPER_ADMIN có audit.manage thu hồi được phiên của user khác và ghi AuditLog; phiên không lộ hash/token', async () => {
    const list = await http()
      .get(`/api/audit-logs/sessions?userId=${viewerId}`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(list.status).toBe(200);
    const bodyText = JSON.stringify(list.body);
    expect(bodyText).not.toContain('tokenHash');
    expect(bodyText).not.toContain('tokenFamily');
    const viewerSession = (list.body.data.sessions as Array<{ id: string; status: string; user: { id: string } }>).find((s) => s.id === viewerSessionId);
    expect(viewerSession).toBeDefined();
    expect(viewerSession?.user.id).toBe(viewerId);

    const revoke = await http()
      .post('/api/audit-logs/sessions/revoke')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ sessionId: viewerSessionId });
    expect(revoke.status).toBe(200);
    expect(revoke.body.data.revoked).toBe(true);

    const audit = await prisma.auditLog.findFirst({
      where: { actorId: superAdminId, action: 'SESSION_REVOKED', entityId: viewerSessionId },
    });
    expect(audit).not.toBeNull();
    expect(audit?.afterJson).toMatchObject({ ownerId: viewerId });

    // Thu hồi lại phiên đã thu hồi là idempotent (revoked=false).
    const again = await http()
      .post('/api/audit-logs/sessions/revoke')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ sessionId: viewerSessionId });
    expect(again.status).toBe(200);
    expect(again.body.data.revoked).toBe(false);

    // Session id sai/không tồn tại trả 404; sessionId không phải UUID trả 400.
    expect((await http().post('/api/audit-logs/sessions/revoke').set('Authorization', `Bearer ${superAdminToken}`).send({ sessionId: randomUUID() })).status).toBe(404);
    expect((await http().post('/api/audit-logs/sessions/revoke').set('Authorization', `Bearer ${superAdminToken}`).send({ sessionId: 'abc' })).status).toBe(400);
  });

  it('danh sách actor phục vụ bộ lọc không lộ dữ liệu nhạy cảm', async () => {
    const res = await http().get('/api/audit-logs/actors').set('Authorization', `Bearer ${superAdminToken}`);
    expect(res.status).toBe(200);
    const actors = res.body.data.actors as Array<{ id: string; fullName: string; email: string; count: number }>;
    // Endpoint giới hạn top 100 actor theo số AuditLog; DB dev có thể tích lũy nhiều user INACTIVE,
    // vì vậy test không yêu cầu một user cụ thể xuất hiện trong top 100.
    expect(Array.isArray(actors)).toBe(true);
    expect(actors.length).toBeLessThanOrEqual(100);
    expect(actors.every((actor) => typeof actor.id === 'string' && typeof actor.fullName === 'string' && typeof actor.email === 'string' && Number.isInteger(actor.count))).toBe(true);
    expect(JSON.stringify(res.body)).not.toContain('password');
    expect(JSON.stringify(res.body)).not.toContain('tokenHash');
  });

  it('không trả lỗi 500 cho query rỗng và giữ meta phân trang chuẩn', async () => {
    const res = await http().get('/api/audit-logs').set('Authorization', `Bearer ${superAdminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.meta).toMatchObject({ page: 1, limit: 20, total: expect.any(Number), totalPages: expect.any(Number) });
    expect(Array.isArray(res.body.data.items)).toBe(true);
  });
});
