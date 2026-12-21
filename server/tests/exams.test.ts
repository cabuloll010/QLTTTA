import bcrypt from 'bcrypt';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';
import { resolveStoredFile } from '../src/middlewares/upload';

const api = createApp();
const suffix = randomUUID().slice(0, 8).toUpperCase();
const password = 'TestPassword!2026';
const users: string[] = []; const roles: string[] = []; const branches: string[] = []; const courses: string[] = [];
const teachers: string[] = []; const students: string[] = []; const classes: string[] = []; const enrollments: string[] = [];
const questionIds: string[] = []; const examIds: string[] = []; const attemptIds: string[] = []; const audioPaths: string[] = [];
let teacherToken = ''; let otherTeacherToken = ''; let studentToken = ''; let otherStudentToken = ''; let managerToken = '';
let classId = ''; let studentId = ''; let examId = ''; let questionId = ''; let attemptId = '';
const mp3 = Buffer.from([0xff, 0xfb, 0x90, 0x64, 0x11, 0x22, 0x33, 0x44, 0x55, 0x66]);
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
async function role(code: string, perms: string[]) {
  const ps = await prisma.permission.findMany({ where: { code: { in: perms } }, select: { id: true } });
  const r = await prisma.role.create({ data: { code: `EX_${suffix}_${code}`, name: `Kiểm thử thi ${code}`, rolePermissions: { create: ps.map((p) => ({ permissionId: p.id })) } } });
  roles.push(r.id); return r.id;
}
async function user(email: string, roleId: string, branchId: string) {
  const u = await prisma.user.create({ data: { email: email.toLowerCase(), fullName: `Tài khoản kiểm thử ${suffix}`, passwordHash: await bcrypt.hash(password, 10), branchId, userRoles: { create: [{ roleId }] } } });
  users.push(u.id); return u.id;
}
async function login(email: string) {
  const r = await request(api).post('/api/auth/login').set('X-Forwarded-For', `10.${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 200)}`).send({ email, password });
  expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body.data.accessToken as string;
}
function audioRequest(req: request.Test, buffer = mp3, name = 'nghe.mp3') { return req.attach('file', buffer, { filename: name, contentType: 'audio/mpeg' }); }
beforeAll(async () => {
  const teacherRole = await role('TEACHER', ['lms.view', 'lms.manage_exam', 'lms.grade', 'lms.take_exam']);
  const otherTeacherRole = await role('OTHER_TEACHER', ['lms.view', 'lms.manage_exam', 'lms.grade']);
  const studentRole = await role('STUDENT', ['lms.view', 'lms.take_exam']);
  const managerRole = await role('MANAGER', ['lms.view', 'lms.manage_exam', 'class.manage']);
  const branch = await prisma.branch.create({ data: { code: `EX${suffix}`, name: `Cơ sở thi ${suffix}`, address: 'Địa chỉ test', phone: `027${suffix.replace(/\D/g, '').padEnd(7, '0').slice(0, 7)}` } });
  branches.push(branch.id);
  const otherBranch = await prisma.branch.create({ data: { code: `EY${suffix}`, name: `Cơ sở khác ${suffix}`, address: 'Địa chỉ khác', phone: `026${suffix.replace(/\D/g, '').padEnd(7, '0').slice(0, 7)}` } });
  branches.push(otherBranch.id);
  const course = await prisma.course.create({ data: { code: `EX${suffix}`, name: 'Khóa thi thử nghiệm', track: 'TOEIC', levelFrom: 'A1', levelTo: 'A2', totalSessions: 2, tuitionFee: 1_000_000 } });
  courses.push(course.id);
  const otherCourse = await prisma.course.create({ data: { code: `EY${suffix}`, name: 'Khóa thi khác', track: 'TOEIC', levelFrom: 'A1', levelTo: 'A2', totalSessions: 2, tuitionFee: 1_000_000 } });
  courses.push(otherCourse.id);
  const tUser = await user(`ex-teacher-${suffix}@example.invalid`, teacherRole, branch.id);
  const oUser = await user(`ex-other-${suffix}@example.invalid`, otherTeacherRole, otherBranch.id);
  const sUser = await user(`ex-student-${suffix}@example.invalid`, studentRole, branch.id);
  const osUser = await user(`ex-other-student-${suffix}@example.invalid`, studentRole, otherBranch.id);
  const mUser = await user(`ex-manager-${suffix}@example.invalid`, managerRole, branch.id);
  const teacher = await prisma.teacherProfile.create({ data: { userId: tUser, teacherCode: `EX${suffix}`, hourlyRate: 300_000 } });
  const otherTeacher = await prisma.teacherProfile.create({ data: { userId: oUser, teacherCode: `EO${suffix}`, hourlyRate: 300_000 } });
  teachers.push(teacher.id, otherTeacher.id);
  const student = await prisma.studentProfile.create({ data: { userId: sUser, studentCode: `EX${suffix}` } });
  const otherStudent = await prisma.studentProfile.create({ data: { userId: osUser, studentCode: `EY${suffix}` } });
  students.push(student.id, otherStudent.id); studentId = student.id;
  const room = await prisma.room.create({ data: { branchId: branch.id, code: `EX${suffix}`, name: 'Phòng thi', floor: 1, capacity: 10 } });
  const otherRoom = await prisma.room.create({ data: { branchId: otherBranch.id, code: `EY${suffix}`, name: 'Phòng khác', floor: 1, capacity: 10 } });
  const cls = await prisma.class.create({ data: { code: `EX${suffix}`, name: 'Lớp thi', branchId: branch.id, courseId: course.id, mainTeacherId: teacher.id, maxStudents: 10, minStudents: 1, startDate: new Date(), endDate: new Date(Date.now() + 86_400_000), status: 'OPEN' } });
  const otherClass = await prisma.class.create({ data: { code: `EY${suffix}`, name: 'Lớp khác', branchId: otherBranch.id, courseId: otherCourse.id, mainTeacherId: otherTeacher.id, maxStudents: 10, minStudents: 1, startDate: new Date(), endDate: new Date(Date.now() + 86_400_000), status: 'OPEN' } });
  classes.push(cls.id, otherClass.id); classId = cls.id;
  const enr = await prisma.enrollment.create({ data: { studentId: student.id, classId, tuitionBase: 1_000_000, finalTuition: 1_000_000, sessionsBought: 2 } });
  const oEnr = await prisma.enrollment.create({ data: { studentId: otherStudent.id, classId: otherClass.id, tuitionBase: 1_000_000, finalTuition: 1_000_000, sessionsBought: 2 } });
  enrollments.push(enr.id, oEnr.id);
  teacherToken = await login(`ex-teacher-${suffix}@example.invalid`);
  otherTeacherToken = await login(`ex-other-${suffix}@example.invalid`);
  studentToken = await login(`ex-student-${suffix}@example.invalid`);
  otherStudentToken = await login(`ex-other-student-${suffix}@example.invalid`);
  managerToken = await login(`ex-manager-${suffix}@example.invalid`);
});
afterAll(async () => {
  for (const p of audioPaths) { try { await fs.promises.unlink(resolveStoredFile(p)); } catch { /* ignore */ } }
  await prisma.examAttempt.deleteMany({ where: { id: { in: attemptIds } } });
  await prisma.exam.deleteMany({ where: { id: { in: examIds } } });
  await prisma.questionBank.deleteMany({ where: { id: { in: questionIds } } });
  await prisma.enrollment.deleteMany({ where: { id: { in: enrollments } } });
  await prisma.class.deleteMany({ where: { id: { in: classes } } });
  await prisma.teacherProfile.deleteMany({ where: { id: { in: teachers } } });
  await prisma.studentProfile.deleteMany({ where: { id: { in: students } } });
  await prisma.room.deleteMany({ where: { code: { in: [`EX${suffix}`, `EY${suffix}`] } } });
  await prisma.course.deleteMany({ where: { id: { in: courses } } });
  await prisma.userRole.deleteMany({ where: { userId: { in: users } } });
  await prisma.user.updateMany({ where: { id: { in: users } }, data: { status: 'INACTIVE' } });
  await prisma.branch.deleteMany({ where: { id: { in: branches } } });
  await prisma.role.deleteMany({ where: { id: { in: roles } } });
});
describe('Lát 4.3 — ngân hàng câu hỏi & thi trực tuyến', () => {
  it('tạo câu hỏi Listening kèm audio MP3 thực, từ chối PDF giả đuôi .mp3 và câu Listening thiếu audio', async () => {
    const fields = { skill: 'LISTENING', level: 'B1', difficulty: 3, prompt: `Nghe đoạn hội thoại ${suffix}`, options: JSON.stringify(['Yes', 'No', 'Maybe', 'Never']), correctAnswer: 'Yes', explanation: 'Đáp án nghe rõ.', status: 'PUBLISHED' };
    const missing = await request(api).post('/api/lms/question-bank').set(auth(teacherToken)).send(fields);
    expect(missing.status).toBe(400);

    const pdf = await request(api).post('/api/lms/question-bank').set(auth(teacherToken)).field('skill', 'LISTENING').field('level', 'B1').field('difficulty', '3').field('prompt', 'Audio giả').field('options', '["A","B"]').field('correctAnswer', 'A').field('status', 'PUBLISHED').attach('file', Buffer.from('%PDF-1.4 fake', 'utf8'), { filename: 'gia-audio.mp3', contentType: 'audio/mpeg' });
    expect(pdf.status).toBe(400);
    expect(pdf.body.error.code).toBe('INVALID_FILE_TYPE');

    const ok = await audioRequest(request(api).post('/api/lms/question-bank').set(auth(teacherToken)).field('skill', fields.skill).field('level', fields.level).field('difficulty', String(fields.difficulty)).field('prompt', fields.prompt).field('options', fields.options).field('correctAnswer', fields.correctAnswer).field('explanation', fields.explanation).field('status', fields.status));
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    questionId = ok.body.data.question.id as string; questionIds.push(questionId);
    const audioUrl = ok.body.data.question.audioUrl as string;
    expect(audioUrl).toMatch(/^\/api\/lms\/question-audio\/[0-9a-f-]{36}\.mp3$/);
    audioPaths.push(`exam-audio/${path.basename(audioUrl)}`);

    const grammar = await request(api).post('/api/lms/question-bank').set(auth(teacherToken)).send({ skill: 'GRAMMAR', level: 'A2', difficulty: 2, prompt: `Chọn đáp án đúng ${suffix}`, options: ['goes', 'go', 'going'], correctAnswer: 'goes', status: 'PUBLISHED' });
    expect(grammar.status).toBe(201);
    questionIds.push(grammar.body.data.question.id);
  });

  it('tạo đề, xuất bản, kiểm tra audio route chỉ cho giáo viên đúng lớp và học viên đang thi', async () => {
    const created = await request(api).post('/api/lms/exams').set(auth(teacherToken)).send({ title: `Đề giữa kỳ ${suffix}`, type: 'MIDTERM', classId, durationMinutes: 15, shuffleQuestions: true, shuffleOptions: true, questionIds: questionIds.slice(0, 2), points: [2, 1] });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    examId = created.body.data.exam.id as string; examIds.push(examId);
    const published = await request(api).patch(`/api/lms/exams/${examId}`).set(auth(teacherToken)).send({ isPublished: true });
    expect(published.status).toBe(200);

    const q = await prisma.questionBank.findUniqueOrThrow({ where: { id: questionId }, select: { audioUrl: true } });
    const own = await request(api).get(q.audioUrl!).set(auth(managerToken));
    expect(own.status).toBe(200);
    expect(own.headers['x-content-type-options']).toBe('nosniff');
    expect(own.headers['cache-control']).toContain('no-store');
    expect(own.body).toBeInstanceOf(Buffer);
    const ranged = await request(api).get(q.audioUrl!).set(auth(managerToken)).set('Range', 'bytes=0-3');
    expect(ranged.status).toBe(206);
    expect(ranged.headers['content-range']).toBe(`bytes 0-3/${mp3.length}`);
    expect((await request(api).get(q.audioUrl!).set(auth(otherTeacherToken))).status).toBe(403);
    expect((await request(api).get(q.audioUrl!).set(auth(otherStudentToken))).status).toBe(403);
    expect((await request(api).get(q.audioUrl!)).status).toBe(401);
    const src = fs.readFileSync(path.resolve(__dirname, '../src/app.ts'), 'utf8');
    expect(src).not.toMatch(/express\.static\s*\(\s*env\.uploadDir/);
  });

  it('bắt đầu thi, ẩn đáp án, lưu đáp án theo thứ tự đã trộn, log chuyển tab nguyên tử và chấm phía server', async () => {
    const started = await request(api).post(`/api/lms/exams/${examId}/start`).set(auth(studentToken));
    expect(started.status, JSON.stringify(started.body)).toBe(201);
    attemptId = started.body.data.attempt.id as string; attemptIds.push(attemptId);
    const attempt = started.body.data.attempt;
    expect(attempt.remainingSeconds).toBeGreaterThan(0);
    expect(attempt.remainingSeconds).toBeLessThanOrEqual(15 * 60);
    expect(attempt.questions).toHaveLength(2);
    const raw = JSON.stringify(started.body);
    expect(raw).not.toContain('correctAnswer');
    expect(raw).not.toContain('explanation');
    const qListening = attempt.questions.find((x: { id: string }) => x.id === questionId);
    expect(qListening.options).toEqual(expect.arrayContaining(['Yes', 'No', 'Maybe', 'Never']));
    const grammar = attempt.questions.find((x: { id: string }) => x.id !== questionId);
    await request(api).put(`/api/lms/attempts/${attemptId}/answers`).set(auth(studentToken)).send({ answers: [{ questionId, answer: 'Yes' }, { questionId: grammar.id, answer: 'goes' }] });

    const events = await Promise.all([1, 2, 3].map(() => request(api).post(`/api/lms/attempts/${attemptId}/proctor-events`).set(auth(studentToken)).send({ event: 'TAB_HIDDEN' })));
    expect(events.map((r) => r.status)).toEqual([200, 200, 200]);
    const stored = await prisma.examAttempt.findUniqueOrThrow({ where: { id: attemptId }, select: { tabSwitchCount: true, proctorEvents: true } });
    expect(stored.tabSwitchCount).toBe(3);
    expect(Array.isArray(stored.proctorEvents) && stored.proctorEvents.length).toBe(3);

    const submitted = await request(api).post(`/api/lms/attempts/${attemptId}/submit`).set(auth(studentToken));
    expect(submitted.status).toBe(200);
    expect(submitted.body.data.result.totalScore).toBe(3);
    expect(submitted.body.data.result.autoSubmitted).toBe(false);

    const again = await request(api).post(`/api/lms/exams/${examId}/start`).set(auth(studentToken));
    expect(again.status).toBe(409);
    expect((await request(api).put(`/api/lms/attempts/${attemptId}/answers`).set(auth(studentToken)).send({ answers: [] })).status).toBe(409);
  });

  it('tự nộp khi quá serverExpiresAt, từ chối học viên/giáo viên sai phạm vi và lưu AuditLog', async () => {
    const exam = await prisma.exam.create({ data: { classId, title: `Đề quá giờ ${suffix}`, type: 'QUIZ', durationMinutes: 1, isPublished: true, examQuestions: { create: [{ questionId, orderNo: 1, points: 1 }] } } });
    examIds.push(exam.id);
    const start = await request(api).post(`/api/lms/exams/${exam.id}/start`).set(auth(studentToken));
    expect(start.status).toBe(201);
    const autoAttemptId = start.body.data.attempt.id as string; attemptIds.push(autoAttemptId);
    expect((await request(api).get(`/api/lms/attempts/${autoAttemptId}`).set(auth(otherStudentToken))).status).toBe(403);
    expect((await request(api).get(`/api/lms/attempts/${autoAttemptId}`).set(auth(otherTeacherToken))).status).toBe(403);
    expect((await request(api).post(`/api/lms/attempts/${autoAttemptId}/proctor-events`).set(auth(otherStudentToken)).send({ event: 'WINDOW_BLUR' })).status).toBe(403);

    await prisma.examAttempt.update({ where: { id: autoAttemptId }, data: { serverExpiresAt: new Date(Date.now() - 60_000) } });
    const tooLate = await request(api).put(`/api/lms/attempts/${autoAttemptId}/answers`).set(auth(studentToken)).send({ answers: [{ questionId, answer: 'Yes' }] });
    expect(tooLate.status).toBe(409);
    expect(tooLate.body.error.code).toBe('ATTEMPT_EXPIRED');
    const row = await prisma.examAttempt.findUniqueOrThrow({ where: { id: autoAttemptId }, select: { submittedAt: true, autoSubmitted: true } });
    expect(row.submittedAt).toBeTruthy();
    expect(row.autoSubmitted).toBe(true);

    const logs = await prisma.auditLog.count({ where: { entity: 'ExamAttempt', entityId: autoAttemptId } });
    expect(logs).toBeGreaterThanOrEqual(2);
    expect(studentId).toBeTruthy();
  });

  it('chặn IDOR giáo viên khác lớp và chặn học viên lớp khác trên API đề thi', async () => {
    expect((await request(api).get('/api/lms/exams').set(auth(otherTeacherToken))).body.data.exams.some((x: { id: string }) => x.id === examId)).toBe(false);
    expect((await request(api).patch(`/api/lms/exams/${examId}`).set(auth(otherTeacherToken)).send({ title: 'Hack' })).status).toBe(403);
    expect((await request(api).post(`/api/lms/exams/${examId}/start`).set(auth(otherStudentToken))).status).toBe(403);
    expect((await request(api).post('/api/lms/exams').set(auth(otherTeacherToken)).send({ title: 'Trộm', type: 'QUIZ', classId, durationMinutes: 10, questionIds: [questionId] })).status).toBe(403);
  });
});
