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
const password = 'WritingTest!2026';
const roleIds: string[] = [];
const userIds: string[] = [];
const branchIds: string[] = [];
const profileIds: string[] = [];
const classIds: string[] = [];
const enrollmentIds: string[] = [];
const assignmentIds: string[] = [];
const submissionIds: string[] = [];
let teacherToken = '';
let otherTeacherToken = '';
let managerToken = '';
let studentToken = '';
let submissionId = '';
let assignmentId = '';
let teacherUserId = '';
let classId = '';
const email = (label: string) => `${label}.${suffix.toLowerCase()}@example.invalid`;
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

function mockResponse(content: string) { return { choices: [{ message: { content } }], usage: { prompt_tokens: 40, completion_tokens: 80 } }; }
function validRubric() {
  return {
    taskResponse: { score: 7, feedback: 'Đáp ứng yêu cầu đề bài.' },
    coherence: { score: 6.5, feedback: 'Ý chính rõ, liên kết câu cần chặt hơn.' },
    vocabulary: { score: 6, feedback: 'Từ vựng phù hợp nhưng còn lặp.' },
    grammar: { score: 6, feedback: 'Có lỗi mạo từ và thì.' },
    corrections: [{ original: 'I go to school yesterday', suggested: 'I went to school yesterday', reason: 'Dùng thì quá khứ với yesterday.' }],
    overallFeedback: 'Bài viết khá tốt, cần chú ý thì quá khứ và từ nối.',
  };
}
async function makeRole(label: string, permissions: string[]) {
  const rows = await prisma.permission.findMany({ where: { code: { in: permissions } }, select: { id: true } });
  expect(rows).toHaveLength(permissions.length);
  const role = await prisma.role.create({ data: { code: `AIW_${suffix}_${label}`, name: `Vai trò Writing ${label}`, rolePermissions: { create: rows.map((row) => ({ permissionId: row.id })) } } });
  roleIds.push(role.id);
  return role.id;
}
async function makeUser(label: string, roleId: string, branchId: string | null) {
  const row = await prisma.user.create({ data: { email: email(label), fullName: `Nhân sự Writing ${label}`, passwordHash: await bcrypt.hash(password, 10), branchId, userRoles: { create: [{ roleId }] } } });
  userIds.push(row.id);
  const login = await request(api).post('/api/auth/login').set('X-Forwarded-For', `10.${Math.floor(Math.random() * 190) + 20}.${Math.floor(Math.random() * 190) + 20}.${Math.floor(Math.random() * 190) + 20}`).send({ email: email(label), password });
  expect(login.status, JSON.stringify(login.body)).toBe(200);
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

  const teacherRole = await makeRole('TEACHER', ['lms.grade', 'ai.writing_assist']);
  const otherTeacherRole = await makeRole('OTHER_TEACHER', ['lms.grade', 'ai.writing_assist']);
  const managerRole = await makeRole('MANAGER', ['system.manage']);
  const studentRole = await makeRole('STUDENT', ['lms.view', 'lms.submit']);
  const branch = await prisma.branch.create({ data: { code: `WR${suffix}`, name: `Cơ sở Writing ${suffix}`, address: '12 Đường Kiểm Thử', phone: '02837030501' } });
  const otherBranch = await prisma.branch.create({ data: { code: `WX${suffix}`, name: `Cơ sở khác ${suffix}`, address: '13 Đường Kiểm Thử', phone: '02837030502' } });
  branchIds.push(branch.id, otherBranch.id);
  const course = await prisma.course.create({ data: { code: `WC${suffix}`, name: 'Khóa Writing', track: 'IELTS', levelFrom: 'A2', levelTo: 'B1', totalSessions: 2, tuitionFee: 1000000 } });
  const teacherUser = await makeUser('teacher', teacherRole, branch.id);
  const otherTeacherUser = await makeUser('other-teacher', otherTeacherRole, otherBranch.id);
  const managerUser = await makeUser('manager', managerRole, null);
  const studentUser = await makeUser('student', studentRole, branch.id);
  const teacher = await prisma.teacherProfile.create({ data: { userId: teacherUser.id, teacherCode: `WT${suffix}`, hourlyRate: 300000 } });
  const otherTeacher = await prisma.teacherProfile.create({ data: { userId: otherTeacherUser.id, teacherCode: `WO${suffix}`, hourlyRate: 300000 } });
  const student = await prisma.studentProfile.create({ data: { userId: studentUser.id, studentCode: `WS${suffix}` } });
  profileIds.push(teacher.id, otherTeacher.id, student.id);
  const cls = await prisma.class.create({ data: { code: `WCL${suffix}`, name: 'Lớp Writing', branchId: branch.id, courseId: course.id, mainTeacherId: teacher.id, maxStudents: 10, minStudents: 1, startDate: new Date(), endDate: new Date(Date.now() + 30 * 86400000), status: 'OPEN' } });
  classIds.push(cls.id);
  classId = cls.id;
  // Keep the other class in another branch with its own teacher to verify anti-IDOR.
  const otherCls = await prisma.class.create({ data: { code: `WXL${suffix}`, name: 'Lớp khác', branchId: otherBranch.id, courseId: course.id, mainTeacherId: otherTeacher.id, maxStudents: 10, minStudents: 1, startDate: new Date(), endDate: new Date(Date.now() + 30 * 86400000), status: 'OPEN' } });
  classIds.push(otherCls.id);
  const enrollment = await prisma.enrollment.create({ data: { studentId: student.id, classId: cls.id, tuitionBase: 1000000, finalTuition: 1000000, sessionsBought: 2 } });
  enrollmentIds.push(enrollment.id);
  const assignment = await prisma.assignment.create({ data: { classId: cls.id, title: `Writing essay ${suffix}`, skill: 'WRITING', description: 'Write about your favorite place.', dueAt: new Date(Date.now() + 86400000), maxScore: 10 } });
  assignmentIds.push(assignment.id);
  assignmentId = assignment.id;
  const submission = await prisma.submission.create({ data: { assignmentId: assignment.id, enrollmentId: enrollment.id, textAnswer: 'I go to school yesterday and it was very interesting because I meet many friends in my class.', } });
  submissionIds.push(submission.id);
  submissionId = submission.id;
  const speakingAssignment = await prisma.assignment.create({ data: { classId: otherCls.id, title: 'Speaking task', skill: 'SPEAKING', description: 'Record yourself.', dueAt: new Date(Date.now() + 86400000), maxScore: 10 } });
  assignmentIds.push(speakingAssignment.id);
  teacherToken = teacherUser.token;
  otherTeacherToken = otherTeacherUser.token;
  managerToken = managerUser.token;
  studentToken = studentUser.token;
  teacherUserId = teacherUser.id;
});

beforeEach(() => { createMock.mockReset(); resetAiClientForTests(); });
afterAll(async () => {
  await prisma.aiQueryLog.deleteMany({ where: { userId: { in: userIds }, feature: 'WRITING_DRAFT' } });
  await prisma.submission.deleteMany({ where: { id: { in: submissionIds } } });
  await prisma.assignment.deleteMany({ where: { id: { in: assignmentIds } } });
  await prisma.enrollment.deleteMany({ where: { id: { in: enrollmentIds } } });
  await prisma.class.deleteMany({ where: { id: { in: classIds } } });
  await prisma.teacherProfile.deleteMany({ where: { id: { in: profileIds } } });
  await prisma.studentProfile.deleteMany({ where: { id: { in: profileIds } } });
  await prisma.course.deleteMany({ where: { code: `WC${suffix}` } });
  await prisma.refreshToken.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.userRole.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.updateMany({ where: { id: { in: userIds } }, data: { status: 'INACTIVE' } });
  await prisma.rolePermission.deleteMany({ where: { roleId: { in: roleIds } } });
  await prisma.role.deleteMany({ where: { id: { in: roleIds } } });
  await prisma.branch.deleteMany({ where: { id: { in: branchIds } } });
});

describe('Lát 6.4 — AI chấm nháp Writing', () => {
  it('validate schema, chặn RBAC/IDOR, lưu bản nháp không đổi điểm và ghi log', async () => {
    expect((await request(api).post('/api/ai/writing-draft').set(auth(studentToken)).send({ submissionId })).status).toBe(403);
    expect((await request(api).post('/api/ai/writing-draft').set(auth(teacherToken)).send({ submissionId: 'not-a-uuid' })).status).toBe(400);
    expect((await request(api).post('/api/ai/writing-draft').set(auth(otherTeacherToken)).send({ submissionId })).status).toBe(403);

    createMock.mockResolvedValueOnce(mockResponse(JSON.stringify(validRubric())));
    const result = await request(api).post('/api/ai/writing-draft').set(auth(teacherToken)).send({ submissionId });
    expect(result.status, JSON.stringify(result.body)).toBe(200);
    const submitted = result.body.data.submission;
    expect(submitted.aiDraftFeedback.status).toBe('DRAFT');
    expect(submitted.aiDraftFeedback.modelGenerated).toBe(true);
    expect(submitted.aiDraftFeedback.rubric.taskResponse.score).toBe(7);
    expect(submitted.aiDraftFeedback.rubric.corrections).toHaveLength(1);
    expect(submitted.score).toBeNull();
    expect(submitted.teacherFeedback).toBeNull();
    const stored = await prisma.submission.findUnique({ where: { id: submissionId } });
    expect(stored?.score).toBeNull();
    expect(stored?.teacherFeedback).toBeNull();
    expect(stored?.aiDraftFeedback).not.toBeNull();
    const log = await prisma.aiQueryLog.findFirst({ where: { userId: teacherUserId, feature: 'WRITING_DRAFT' }, orderBy: { createdAt: 'desc' } });
    expect(log?.status).toBe('SUCCESS');
    expect(log?.promptSummary).toContain('feature=WRITING_DRAFT');
    expect(log?.promptSummary).not.toContain('I go to school yesterday');
    expect(log?.promptSummary).not.toContain('favorite place');
    expect(createMock).toHaveBeenCalledTimes(1);
  });

  it('trả fallback an toàn khi model trả JSON lệch schema và vẫn giữ bản nháp nháp', async () => {
    createMock.mockResolvedValueOnce(mockResponse(JSON.stringify({ taskResponse: 'sai' }))).mockResolvedValueOnce(mockResponse('văn bản không phải json'));
    const result = await request(api).post('/api/ai/writing-draft').set(auth(teacherToken)).send({ submissionId });
    expect(result.status).toBe(200);
    expect(result.body.data.submission.aiDraftFeedback.status).toBe('DRAFT');
    expect(result.body.data.submission.aiDraftFeedback.modelGenerated).toBe(false);
    expect(result.body.data.submission.aiDraftFeedback.rubric.corrections).toEqual([]);
    expect(result.body.data.submission.score).toBeNull();
  });

  it('quản lý toàn chuỗi vẫn phải có quyền phù hợp và từ chối bài không phải Writing', async () => {
    expect((await request(api).post('/api/ai/writing-draft').set(auth(managerToken)).send({ submissionId: assignmentId })).status).toBe(404);
  });
});
