import bcrypt from 'bcrypt';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const createMock = vi.fn();
vi.mock('openai', () => ({ default: class MockOpenAI { chat = { completions: { create: (...args: unknown[]) => createMock(...args) } }; } }));

let createApp: typeof import('../src/app').createApp;
let prisma: typeof import('../src/config/prisma').prisma;
let readonlyPrisma: ReturnType<typeof import('../src/config/prisma').createReadonlyPrisma>;
let api: ReturnType<typeof import('../src/app').createApp>;
let resetAiClientForTests: typeof import('../src/utils/aiClient').resetAiClientForTests;

const suffix = randomUUID().slice(0, 8).toUpperCase();
const password = 'TextSqlTest!2026';
const roleIds: string[] = [];
const userIds: string[] = [];
let adminToken = '';
let guestToken = '';
let readonlyUrl = '';
const email = (label: string) => `${label}.${suffix.toLowerCase()}@example.invalid`;
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

function mockResponse(content: string) { return { choices: [{ message: { content } },], usage: { prompt_tokens: 10, completion_tokens: 5 } }; }
async function makeRole(label: string, permissions: string[]) {
  const rows = await prisma.permission.findMany({ where: { code: { in: permissions } }, select: { id: true } });
  expect(rows).toHaveLength(permissions.length);
  const role = await prisma.role.create({ data: { code: `AIS_${suffix}_${label}`, name: `Vai trò Text SQL ${label}`, rolePermissions: { create: rows.map((row) => ({ permissionId: row.id })) } } });
  roleIds.push(role.id);
  return role.id;
}
async function makeUser(label: string, roleId: string) {
  const row = await prisma.user.create({ data: { email: email(label), fullName: `Nhân sự SQL ${label}`, passwordHash: await bcrypt.hash(password, 10), userRoles: { create: [{ roleId }] } } });
  userIds.push(row.id);
  const login = await request(api).post('/api/auth/login').set('X-Forwarded-For', `10.${Math.floor(Math.random() * 190) + 20}.${Math.floor(Math.random() * 190) + 20}.${Math.floor(Math.random() * 190) + 20}`).send({ email: email(label), password });
  expect(login.status).toBe(200);
  return login.body.data.accessToken as string;
}

beforeAll(async () => {
  expect(process.env.DATABASE_URL ?? '').toContain('meridian_erp_e2e');
  const rootEnv = dotenv.parse(fs.readFileSync(path.resolve(__dirname, '..', '..', '.env')));
  const parsedReadonly = new URL(rootEnv.DATABASE_READONLY_URL ?? '');
  parsedReadonly.pathname = '/meridian_erp_e2e';
  readonlyUrl = parsedReadonly.toString();
  process.env.DATABASE_READONLY_URL = readonlyUrl;
  process.env.AI_BASE_URL = 'http://ai.test.invalid/v1';
  process.env.AI_API_KEY = 'test-key';
  process.env.AI_MODEL_DEFAULT = 'bee-tok/deepseek-v4.1-flash-1214';
  ({ createApp } = await import('../src/app'));
  ({ prisma } = await import('../src/config/prisma'));
  ({ resetAiClientForTests } = await import('../src/utils/aiClient'));
  const config = await import('../src/config/prisma');
  readonlyPrisma = config.createReadonlyPrisma();
  api = createApp();
  const count = await readonlyPrisma?.$queryRawUnsafe<Array<{ count: bigint }>>("SELECT count(*)::bigint AS count FROM pg_views WHERE schemaname = 'public' AND viewname LIKE 'v_ai_%'");
  expect(Number(count?.[0]?.count ?? 0)).toBe(8);
  const adminRole = await makeRole('ADMIN', ['system.manage']);
  const guestRole = await makeRole('GUEST', ['crm.view']);
  adminToken = await makeUser('admin', adminRole);
  guestToken = await makeUser('guest', guestRole);
});
beforeEach(() => { createMock.mockReset(); resetAiClientForTests(); });
afterAll(async () => {
  await readonlyPrisma?.$disconnect().catch(() => undefined);
  await prisma.aiQueryLog.deleteMany({ where: { userId: { in: userIds }, feature: 'TEXT_TO_SQL' } });
  await prisma.refreshToken.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.userRole.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.updateMany({ where: { id: { in: userIds } }, data: { status: 'INACTIVE' } });
  await prisma.rolePermission.deleteMany({ where: { roleId: { in: roleIds } } });
  await prisma.role.deleteMany({ where: { id: { in: roleIds } } });
});

describe('Lát 6.3 — Text-to-SQL chỉ đọc', () => {
  it('trả 8 câu mẫu và chặn RBAC', async () => {
    const sample = await request(api).get('/api/ai/text-to-sql/samples').set(auth(adminToken));
    expect(sample.status).toBe(200);
    expect(sample.body.data.samples).toHaveLength(8);
    const denied = await request(api).post('/api/ai/text-to-sql').set(auth(guestToken)).send({ question: 'Xem báo cáo doanh thu theo chi nhánh' });
    expect(denied.status).toBe(403);
  });

  it('thực thi SELECT whitelist qua ai_readonly và trả kết quả cùng chart suggestion', async () => {
    createMock.mockResolvedValueOnce(mockResponse('SELECT branch_name, net_profit FROM v_ai_branch_finance_monthly ORDER BY month_key LIMIT 20'));
    const result = await request(api).post('/api/ai/text-to-sql').set(auth(adminToken)).send({ question: 'Lợi nhuận theo chi nhánh trong các tháng gần đây?' });
    expect(result.status, JSON.stringify(result.body)).toBe(200);
    expect(result.body.data.available).toBe(true);
    expect(result.body.data.columns).toContain('net_profit');
    expect(result.body.data.rows.length).toBeGreaterThan(0);
    expect(['bar', 'line']).toContain(result.body.data.chart.type);
    expect(result.body.data.sql).toContain('v_ai_branch_finance_monthly');
    const log = await prisma.aiQueryLog.findFirst({ where: { userId: (await prisma.user.findUnique({ where: { email: email('admin') }, select: { id: true } }))?.id, feature: 'TEXT_TO_SQL' }, orderBy: { createdAt: 'desc' } });
    expect(log?.status).toBe('SUCCESS');
    expect(log?.generatedSql).toContain('v_ai_branch_finance_monthly');
    const grants = await readonlyPrisma?.$queryRawUnsafe<Array<{ privilege_type: string }>>("SELECT privilege_type FROM information_schema.role_table_grants WHERE grantee = current_user AND table_name = 'v_ai_branch_finance_monthly'");
    expect(grants?.some((grant) => grant.privilege_type === 'SELECT')).toBe(true);
    expect(grants?.some((grant) => ['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'].includes(grant.privilege_type))).toBe(false);
  });

  it.each([
    ['write statement', 'DELETE FROM v_ai_overdue_tuition'],
    ['DDL', 'DROP TABLE v_ai_overdue_tuition'],
    ['multiple statements', 'SELECT * FROM v_ai_overdue_tuition; SELECT 1'],
    ['unknown table', 'SELECT * FROM "User"'],
    ['system catalog', 'SELECT * FROM pg_catalog.pg_tables'],
    ['excessive limit', 'SELECT * FROM v_ai_overdue_tuition LIMIT 201'],
    ['comment', 'SELECT * FROM v_ai_overdue_tuition -- nope'],
  ])('chặn %s và không gửi SQL tới DB', async (_label, sql) => {
    createMock.mockResolvedValueOnce(mockResponse(sql));
    const result = await request(api).post('/api/ai/text-to-sql').set(auth(adminToken)).send({ question: 'Tạo báo cáo theo chi nhánh' });
    expect(result.status).toBe(400);
    expect(result.body.error.code).toBe('AI_SQL_BLOCKED');
    const adminUser = await prisma.user.findUnique({ where: { email: email('admin') }, select: { id: true } });
    const blockedLogs = await prisma.aiQueryLog.count({ where: { userId: adminUser?.id, feature: 'TEXT_TO_SQL', status: 'BLOCKED', promptSummary: 'Tạo báo cáo theo chi nhánh' } });
    expect(blockedLogs).toBeGreaterThan(0);
  });

  it('ép LIMIT 200 khi SQL hợp lệ không có LIMIT', async () => {
    createMock.mockResolvedValueOnce(mockResponse('SELECT class_name, fill_rate_pct FROM v_ai_class_attendance'));
    const result = await request(api).post('/api/ai/text-to-sql').set(auth(adminToken)).send({ question: 'Tỷ lệ lấp đầy các lớp đang mở là bao nhiêu?' });
    expect(result.status, JSON.stringify(result.body)).toBe(200);
    expect(result.body.data.sql).toMatch(/LIMIT 200$/);
  });
});
