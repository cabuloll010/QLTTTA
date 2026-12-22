import bcrypt from 'bcrypt';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const createMock = vi.fn();
vi.mock('openai', () => ({ default: class MockOpenAI { chat = { completions: { create: (...args: unknown[]) => createMock(...args) } }; } }));

let createApp: typeof import('../src/app').createApp;
let prisma: typeof import('../src/config/prisma').prisma;
let api: ReturnType<typeof import('../src/app').createApp>;
let resetAiClientForTests: typeof import('../src/utils/aiClient').resetAiClientForTests;
const suffix = randomUUID().slice(0, 8).toUpperCase();
const password = 'QuestionGen!2026';
const roleIds: string[] = [];
const userIds: string[] = [];
const questionIds: string[] = [];
let teacherToken = '';
let studentToken = '';
let teacherUserId = '';
const email = (label: string) => `${label}.${suffix.toLowerCase()}@example.invalid`;
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
function mockResponse(content: string) { return { choices: [{ message: { content } }], usage: { prompt_tokens: 60, completion_tokens: 120 } }; }
async function makeRole(label: string, permissions: string[]) {
  const rows = await prisma.permission.findMany({ where: { code: { in: permissions } }, select: { id: true } });
  expect(rows).toHaveLength(permissions.length);
  const role = await prisma.role.create({ data: { code: `AIQ_${suffix}_${label}`, name: `Vai trò sinh câu hỏi ${label}`, rolePermissions: { create: rows.map((row) => ({ permissionId: row.id })) } } });
  roleIds.push(role.id);
  return role.id;
}
async function makeUser(label: string, roleId: string) {
  const row = await prisma.user.create({ data: { email: email(label), fullName: `Nhân sự sinh câu hỏi ${label}`, passwordHash: await bcrypt.hash(password, 10), userRoles: { create: [{ roleId }] } } });
  userIds.push(row.id);
  const login = await request(api).post('/api/auth/login').set('X-Forwarded-For', `10.${Math.floor(Math.random() * 190) + 20}.${Math.floor(Math.random() * 190) + 20}.${Math.floor(Math.random() * 190) + 20}`).send({ email: email(label), password });
  expect(login.status).toBe(200);
  return { id: row.id, token: login.body.data.accessToken as string };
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
  const teacherRole = await makeRole('TEACHER', ['lms.manage_exam', 'ai.question_gen']);
  const studentRole = await makeRole('STUDENT', ['lms.view']);
  const teacher = await makeUser('teacher', teacherRole);
  const student = await makeUser('student', studentRole);
  teacherToken = teacher.token;
  teacherUserId = teacher.id;
  studentToken = student.token;
});
beforeEach(() => { createMock.mockReset(); resetAiClientForTests(); });
afterAll(async () => {
  await prisma.aiQueryLog.deleteMany({ where: { userId: { in: userIds }, feature: 'QUESTION_GEN' } });
  await prisma.questionBank.deleteMany({ where: { id: { in: questionIds } } });
  await prisma.refreshToken.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.userRole.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.updateMany({ where: { id: { in: userIds } }, data: { status: 'INACTIVE' } });
  await prisma.rolePermission.deleteMany({ where: { roleId: { in: roleIds } } });
  await prisma.role.deleteMany({ where: { id: { in: roleIds } } });
});

describe('Lát 6.5 — AI sinh câu hỏi trắc nghiệm', () => {
  const validQuestions = () => ({
    questions: [
      { prompt: 'She ____ to school every morning.', options: ['go', 'goes', 'going', 'gone'], correctAnswer: 'goes', explanation: 'Chủ ngữ ngôi thứ ba số ít dùng goes.' },
      { prompt: 'They ____ football yesterday.', options: ['play', 'played', 'playing', 'plays'], correctAnswer: 'played', explanation: 'Yesterday dùng thì quá khứ đơn.' },
    ],
  });

  it('chặn RBAC, validate payload, lưu QuestionBank DRAFT với aiGenerated và ghi AuditLog', async () => {
    expect((await request(api).post('/api/ai/questions/generate').set(auth(studentToken)).send({ skill: 'GRAMMAR', level: 'A2', topic: 'Thì hiện tại' })).status).toBe(403);
    expect((await request(api).post('/api/ai/questions/generate').set(auth(teacherToken)).send({ skill: 'GRAMMAR', level: 'A2', topic: 'x', count: 2 })).status).toBe(400);

    createMock.mockResolvedValueOnce(mockResponse(JSON.stringify(validQuestions())));
    const result = await request(api).post('/api/ai/questions/generate').set(auth(teacherToken)).send({ skill: 'GRAMMAR', level: 'A2', difficulty: 2, topic: 'Thì hiện tại đơn và quá khứ đơn', count: 2 });
    expect(result.status, JSON.stringify(result.body)).toBe(201);
    expect(result.body.data.generated).toBe(2);
    const rows = result.body.data.questions as Array<{ id: string; status: string; aiGenerated: boolean; correctAnswer: string; optionsJson: string[] }>;
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      questionIds.push(row.id);
      expect(row.status).toBe('DRAFT');
      expect(row.aiGenerated).toBe(true);
      expect(row.optionsJson).toContain(row.correctAnswer);
    }
    const audit = await prisma.auditLog.findFirst({ where: { actorId: teacherUserId, action: 'AI_QUESTION_BANK_GENERATED' }, orderBy: { createdAt: 'desc' } });
    expect(audit).not.toBeNull();
    const log = await prisma.aiQueryLog.findFirst({ where: { userId: teacherUserId, feature: 'QUESTION_GEN' }, orderBy: { createdAt: 'desc' } });
    expect(log?.status).toBe('SUCCESS');
  });

  it('loại câu hỏi có đáp án không nằm trong lựa chọn và trả message an toàn', async () => {
    createMock.mockResolvedValueOnce(mockResponse(JSON.stringify({ questions: [{ prompt: 'Bad question', options: ['A', 'B'], correctAnswer: 'C', explanation: 'sai' }] })));
    const result = await request(api).post('/api/ai/questions/generate').set(auth(teacherToken)).send({ skill: 'GRAMMAR', level: 'A2', topic: 'Kiểm tra đáp án không hợp lệ', count: 1 });
    expect(result.status).toBe(201);
    expect(result.body.data.generated).toBe(0);
    expect(result.body.data.questions).toEqual([]);
  });

  it('fallback khi AI chưa khả dụng hoặc JSON sai schema', async () => {
    createMock.mockResolvedValueOnce(mockResponse('not json')).mockResolvedValueOnce(mockResponse(JSON.stringify({ questions: [] })));
    const result = await request(api).post('/api/ai/questions/generate').set(auth(teacherToken)).send({ skill: 'VOCAB', level: 'B1', topic: 'Từ vựng môi trường', count: 3 });
    expect(result.status).toBe(201);
    expect(result.body.data.generated).toBe(0);
    expect(result.body.data.message).toContain('AI');
  });
});
