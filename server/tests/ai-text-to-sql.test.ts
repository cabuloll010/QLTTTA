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
const branchIds: string[] = [];
let adminToken = '';
let branchAToken = '';
let branchBToken = '';
let readonlyUrl = '';
let adminUserId = '';
const email = (label: string) => `${label}.${suffix.toLowerCase()}@example.invalid`;
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

function mockResponse(content: string) { return { choices: [{ message: { content } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }; }
async function makeRole(label: string, permissions: string[]) {
  const rows = await prisma.permission.findMany({ where: { code: { in: permissions } }, select: { id: true } });
  expect(rows).toHaveLength(permissions.length);
  const role = await prisma.role.create({ data: { code: `AIS_${suffix}_${label}`, name: `Vai trò Text SQL ${label}`, rolePermissions: { create: rows.map((row) => ({ permissionId: row.id })) } } });
  roleIds.push(role.id);
  return role.id;
}
async function makeUser(label: string, roleId: string, branchId: string | null = null) {
  const row = await prisma.user.create({ data: { email: email(label), fullName: `Nhân sự SQL ${label}`, passwordHash: await bcrypt.hash(password, 10), branchId, userRoles: { create: [{ roleId }] } } });
  userIds.push(row.id);
  const login = await request(api).post('/api/auth/login').set('X-Forwarded-For', `10.${Math.floor(Math.random() * 190) + 20}.${Math.floor(Math.random() * 190) + 20}.${Math.floor(Math.random() * 190) + 20}`).send({ email: email(label), password });
  expect(login.status).toBe(200);
  return { id: row.id, token: login.body.data.accessToken as string };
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
  const branchRole = await makeRole('BRANCH', ['ai.text_to_sql']);
  const branchA = await prisma.branch.create({ data: { code: `STA${suffix}`, name: `Chi nhánh A ${suffix}`, address: '1 Đường A', phone: '02837030601' } });
  const branchB = await prisma.branch.create({ data: { code: `STB${suffix}`, name: `Chi nhánh B ${suffix}`, address: '2 Đường B', phone: '02837030602' } });
  branchIds.push(branchA.id, branchB.id);
  const admin = await makeUser('admin', adminRole);
  const branchAUser = await makeUser('branch-a', branchRole, branchA.id);
  const branchBUser = await makeUser('branch-b', branchRole, branchB.id);
  adminToken = admin.token;
  adminUserId = admin.id;
  branchAToken = branchAUser.token;
  branchBToken = branchBUser.token;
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
  await prisma.branch.deleteMany({ where: { id: { in: branchIds } } });
});

describe('Lát 6.3 — Text-to-SQL chỉ đọc', () => {
  it('trả 8 câu mẫu; khóa truy vấn toàn chuỗi cho tài khoản không có system.manage', async () => {
    const sample = await request(api).get('/api/ai/text-to-sql/samples').set(auth(adminToken));
    expect(sample.status).toBe(200);
    expect(sample.body.data.samples).toHaveLength(8);
    expect((await request(api).post('/api/ai/text-to-sql').set(auth(branchAToken)).send({ question: 'Xem báo cáo doanh thu theo chi nhánh' })).status).toBe(403);
    expect((await request(api).post('/api/ai/text-to-sql').set(auth(branchBToken)).send({ question: 'Xem báo cáo doanh thu theo chi nhánh' })).status).toBe(403);
    expect(createMock).not.toHaveBeenCalled();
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
    const log = await prisma.aiQueryLog.findFirst({ where: { userId: adminUserId, feature: 'TEXT_TO_SQL' }, orderBy: { createdAt: 'desc' } });
    expect(log?.status).toBe('SUCCESS');
    expect(log?.generatedSql).toContain('v_ai_branch_finance_monthly');
    expect(log?.promptSummary).toContain('feature=TEXT_TO_SQL');
    expect(log?.promptSummary).not.toContain('Lợi nhuận theo chi nhánh');
    const grants = await readonlyPrisma?.$queryRawUnsafe<Array<{ privilege_type: string }>>("SELECT privilege_type FROM information_schema.role_table_grants WHERE grantee = current_user AND table_name = 'v_ai_branch_finance_monthly'");
    expect(grants?.some((grant) => grant.privilege_type === 'SELECT')).toBe(true);
    expect(grants?.some((grant) => ['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'].includes(grant.privilege_type))).toBe(false);
  });

  it.each([
    ['write statement', 'DELETE FROM v_ai_overdue_tuition'],
    ['DDL', 'DROP TABLE v_ai_overdue_tuition'],
    ['multiple statements', 'SELECT * FROM v_ai_overdue_tuition; SELECT 1'],
    ['unknown table', 'SELECT * FROM User'],
    ['system catalog', 'SELECT * FROM pg_catalog.pg_tables'],
    ['excessive limit', 'SELECT * FROM v_ai_overdue_tuition LIMIT 201'],
    ['comment', 'SELECT * FROM v_ai_overdue_tuition -- nope'],
    ['block comment', 'SELECT * FROM v_ai_overdue_tuition /* nope */'],
    ['mixed case pg function', 'SeLeCt * FrOm v_ai_overdue_tuition WhErE pg_SlEeP(5) IS NULL'],
    ['dblink', 'SELECT * FROM dblink(secret)'],
    ['set_config', 'SELECT set_config(foo, bar, false)'],
    ['dollar quote', 'SELECT * FROM v_ai_overdue_tuition $$ hidden $$'],
    ['quoted table desync', 'SELECT 1 FROM v_ai_overdue_tuition "a\'" CROSS JOIN User u'],
    ['comma join', 'SELECT * FROM v_ai_overdue_tuition, User u'],
    ['subquery', 'SELECT * FROM (SELECT * FROM v_ai_overdue_tuition) t'],
    ['hidden limit', 'SELECT * FROM (SELECT * FROM v_ai_overdue_tuition LIMIT 5) t'],
    ['CTE', 'WITH x AS (SELECT * FROM v_ai_overdue_tuition) SELECT * FROM x'],
    ['UNION', 'SELECT 1 FROM v_ai_overdue_tuition UNION SELECT 2 FROM User'],
    ['JOIN', 'SELECT * FROM v_ai_overdue_tuition JOIN User u ON true'],
    ['information schema', 'SELECT * FROM information_schema.tables'],
  ])('chặn %s và ghi BLOCKED, không chạy query', async (label, sql) => {
    const question = `Kiểm thử SQL guard ${label} ${suffix}`;
    createMock.mockResolvedValueOnce(mockResponse(sql));
    const result = await request(api).post('/api/ai/text-to-sql').set(auth(adminToken)).send({ question });
    expect(result.status).toBe(400);
    expect(result.body.error.code).toBe('AI_SQL_BLOCKED');
    const logs = await prisma.aiQueryLog.findMany({ where: { userId: adminUserId, feature: 'TEXT_TO_SQL', status: 'BLOCKED' }, orderBy: { createdAt: 'desc' }, take: 1 });
    expect(logs[0]?.promptSummary).toContain('promptLength=');
    expect(logs[0]?.promptSummary).not.toContain(question);
    expect(logs[0]?.generatedSql).not.toContain("'");
  });

  it('không ghi SĐT/email từ câu hỏi vào AiQueryLog và không lưu literal SQL', async () => {
    createMock.mockResolvedValueOnce(mockResponse("SELECT class_name, attendance_rate_pct FROM v_ai_class_attendance WHERE class_name = 'Lớp 0901234567 demo@example.invalid'"));
    const result = await request(api).post('/api/ai/text-to-sql').set(auth(adminToken)).send({ question: 'Tìm 0901234567 demo@example.invalid theo lớp nào?' });
    expect(result.status).toBe(400);
    const log = await prisma.aiQueryLog.findFirst({ where: { userId: adminUserId, feature: 'TEXT_TO_SQL' }, orderBy: { createdAt: 'desc' } });
    expect(log?.promptSummary).not.toContain('0901234567');
    expect(log?.promptSummary).not.toContain('demo@example.invalid');
    expect(log?.generatedSql).not.toContain('0901234567');
    expect(log?.generatedSql).not.toContain('demo@example.invalid');
  });

  it('ép LIMIT 200 khi SQL hợp lệ không có LIMIT', async () => {
    createMock.mockResolvedValueOnce(mockResponse('SELECT class_name, fill_rate_pct FROM v_ai_class_attendance'));
    const result = await request(api).post('/api/ai/text-to-sql').set(auth(adminToken)).send({ question: 'Tỷ lệ lấp đầy các lớp đang mở là bao nhiêu?' });
    expect(result.status, JSON.stringify(result.body)).toBe(200);
    expect(result.body.data.sql).toMatch(/LIMIT 200$/);
  });

  it('ai_readonly bị từ chối đọc bảng gốc và không có quyền ghi role/membership', async () => {
    await expect(readonlyPrisma?.$queryRawUnsafe('SELECT * FROM "User" LIMIT 1')).rejects.toBeTruthy();
    await expect(readonlyPrisma?.$executeRawUnsafe('CREATE TABLE ai_readonly_test_must_fail (id int)')).rejects.toBeTruthy();
    const role = await readonlyPrisma?.$queryRawUnsafe<Array<{ rolsuper: boolean; rolcreatedb: boolean; rolcreaterole: boolean; rolbypassrls: boolean; rolinherit: boolean }>>("SELECT rolsuper, rolcreatedb, rolcreaterole, rolbypassrls, rolinherit FROM pg_roles WHERE rolname = current_user");
    expect(role?.[0]).toMatchObject({ rolsuper: false, rolcreatedb: false, rolcreaterole: false, rolbypassrls: false, rolinherit: false });
  });
});
