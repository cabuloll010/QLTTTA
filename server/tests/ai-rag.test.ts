import bcrypt from 'bcrypt';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const createMock = vi.fn();
vi.mock('openai', () => ({ default: class MockOpenAI { chat = { completions: { create: (...args: unknown[]) => createMock(...args) } }; } }));

let createApp: typeof import('../src/app').createApp;
let prisma: typeof import('../src/config/prisma').prisma;
let resetAiClientForTests: typeof import('../src/utils/aiClient').resetAiClientForTests;
let api: ReturnType<typeof import('../src/app').createApp>;
const key = randomUUID().slice(0, 8).toUpperCase();
const password = 'RagTest!2026';
const email = (label: string) => `${label}.${key.toLowerCase()}@example.invalid`;
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
const roleIds: string[] = [];
const userIds: string[] = [];
const docIds: string[] = [];
let adminToken = '';
let studentToken = '';

function mockResponse(content: string) {
  return { choices: [{ message: { content } }], usage: { prompt_tokens: 22, completion_tokens: 11 } };
}
async function makeRole(label: string, permissions: string[]) {
  const permissionRows = await prisma.permission.findMany({ where: { code: { in: permissions } }, select: { id: true } });
  expect(permissionRows).toHaveLength(permissions.length);
  const role = await prisma.role.create({ data: { code: `AIR_${key}_${label}`, name: `Vai trò AI kiểm thử ${label}`, rolePermissions: { create: permissionRows.map((permission) => ({ permissionId: permission.id })) } } });
  roleIds.push(role.id);
  return role.id;
}
async function makeUser(label: string, roleId: string) {
  const user = await prisma.user.create({ data: { email: email(label), fullName: `Nhân sự AI ${label}`, passwordHash: await bcrypt.hash(password, 10), userRoles: { create: [{ roleId }] } } });
  userIds.push(user.id);
  const login = await request(api).post('/api/auth/login').set('X-Forwarded-For', `10.${Math.floor(Math.random() * 200) + 20}.${Math.floor(Math.random() * 200) + 20}.${Math.floor(Math.random() * 200) + 20}`).send({ email: email(label), password });
  expect(login.status, JSON.stringify(login.body)).toBe(200);
  return login.body.data.accessToken as string;
}

beforeAll(async () => {
  expect(process.env.DATABASE_URL ?? '').toContain('meridian_erp_e2e');
  process.env.AI_BASE_URL = 'http://ai.test.invalid/v1';
  process.env.AI_API_KEY = 'test-key';
  process.env.AI_MODEL_DEFAULT = 'bee-tok/deepseek-v4.1-flash-1214';
  ({ createApp } = await import('../src/app'));
  ({ prisma } = await import('../src/config/prisma'));
  ({ resetAiClientForTests } = await import('../src/utils/aiClient'));
  api = createApp();
  const adminRole = await makeRole('ADMIN', ['system.manage']);
  const studentRole = await makeRole('STUDENT', ['ai.chatbot']);
  adminToken = await makeUser('admin', adminRole);
  studentToken = await makeUser('student', studentRole);
});
beforeEach(() => { createMock.mockReset(); resetAiClientForTests(); });
afterAll(async () => {
  await prisma.aiQueryLog.deleteMany({ where: { userId: { in: userIds }, feature: 'CHATBOT_RAG' } });
  await prisma.knowledgeDocument.deleteMany({ where: { id: { in: docIds } } });
  await prisma.refreshToken.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.userRole.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.updateMany({ where: { id: { in: userIds } }, data: { status: 'INACTIVE' } });
  await prisma.rolePermission.deleteMany({ where: { roleId: { in: roleIds } } });
  await prisma.role.deleteMany({ where: { id: { in: roleIds } } });
});

describe('Lát 6.2 — Chatbot RAG và quản trị tài liệu tri thức', () => {
  it('chặn RBAC, validate payload, CRUD quản trị, chỉ truy xuất tài liệu active và trả nguồn', async () => {

    const denied = await request(api).get('/api/ai/knowledge').set(auth(studentToken));
    expect(denied.status).toBe(403);

    const invalid = await request(api).post('/api/ai/knowledge').set(auth(adminToken)).send({ title: 'x', category: 'POLICY', content: 'ngắn' });
    expect(invalid.status).toBe(400);

    const created = await request(api).post('/api/ai/knowledge').set(auth(adminToken)).send({ title: `Chính sách bảo lưu ${key}`, category: 'POLICY', content: `Mã chính sách ${key.toLowerCase()} quy định học viên gửi yêu cầu bảo lưu cho quản lý chi nhánh khi còn lý do phù hợp.` });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const activeId = created.body.data.document.id as string;
    docIds.push(activeId);

    const archived = await request(api).post('/api/ai/knowledge').set(auth(adminToken)).send({ title: `Bảo lưu tài liệu đã lưu ${key}`, category: 'POLICY', content: 'Tài liệu lưu trữ về yêu cầu bảo lưu học viên và quy trình quản lý chi nhánh.' });
    expect(archived.status).toBe(201);
    const archivedId = archived.body.data.document.id as string;
    docIds.push(archivedId);
    const archiveResult = await request(api).delete(`/api/ai/knowledge/${archivedId}`).set(auth(adminToken));
    expect(archiveResult.status).toBe(200);
    expect(archiveResult.body.data.document.isActive).toBe(false);

    const updated = await request(api).patch(`/api/ai/knowledge/${activeId}`).set(auth(adminToken)).send({ title: `Chính sách bảo lưu cập nhật ${key}` });
    expect(updated.status).toBe(200);
    const list = await request(api).get(`/api/ai/knowledge?search=${encodeURIComponent(key)}&limit=50`).set(auth(adminToken));
    expect(list.status).toBe(200);
    expect(list.body.data.documents.some((row: { id: string }) => row.id === activeId)).toBe(true);

    createMock.mockResolvedValueOnce(mockResponse(JSON.stringify({ answer: 'Học viên có thể gửi yêu cầu bảo lưu cho quản lý chi nhánh.', citations: [1] })));
    const chat = await request(api).post('/api/ai/chat').set(auth(studentToken)).send({ question: `Theo mã chính sách ${key.toLowerCase()}, học viên gửi yêu cầu bảo lưu cho ai?` });
    expect(chat.status, JSON.stringify(chat.body)).toBe(200);
    expect(chat.body.data.answer).toContain('quản lý chi nhánh');
    expect(chat.body.data.sources).toHaveLength(1);
    expect(chat.body.data.sources[0].id).toBe(activeId);
    expect(createMock).toHaveBeenCalledTimes(1);
    const queryLog = await prisma.aiQueryLog.findFirst({ where: { userId: (await prisma.user.findUnique({ where: { email: email('student') }, select: { id: true } }))?.id, feature: 'CHATBOT_RAG' }, orderBy: { createdAt: 'desc' } });
    expect(queryLog?.status).toBe('SUCCESS');
    expect(queryLog?.promptSummary).toContain('promptHash=');
    expect(queryLog?.promptSummary).not.toContain('Theo mã chính sách');

    const missing = await request(api).post('/api/ai/chat').set(auth(studentToken)).send({ question: `zzz${key.toLowerCase()} qqqxyz mmm` });
    expect(missing.status).toBe(200);
    expect(missing.body.data.sources).toEqual([]);
    expect(missing.body.data.answer).toContain('chưa tìm thấy tài liệu');
    const missingLog = await prisma.aiQueryLog.findFirst({ where: { userId: (await prisma.user.findUnique({ where: { email: email('student') }, select: { id: true } }))?.id, feature: 'CHATBOT_RAG' }, orderBy: { createdAt: 'desc' } });
    expect(missingLog?.promptSummary).not.toContain(key.toLowerCase());
    expect((await request(api).post('/api/ai/chat').set(auth(studentToken)).send({ question: 'x' })).status).toBe(400);
    const audit = await prisma.auditLog.findFirst({ where: { entity: 'KnowledgeDocument', entityId: activeId, action: 'AI_KNOWLEDGE_UPDATED' } });
    expect(audit).not.toBeNull();
  });
});
