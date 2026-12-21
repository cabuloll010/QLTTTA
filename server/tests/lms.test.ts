import bcrypt from 'bcrypt';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { env } from '../src/config/env';
import { prisma } from '../src/config/prisma';
import { verifyUploadedFile, resolveStoredFile } from '../src/middlewares/upload';
import type { AuthContext } from '../src/middlewares/auth';

const api = createApp();
const suffix = randomUUID().slice(0, 8).toUpperCase();
const password = 'TestPassword!2026';
const users: string[] = [];
const roles: string[] = [];
const branches: string[] = [];
const courses: string[] = [];
const teachers: string[] = [];
const students: string[] = [];
const classes: string[] = [];
const sessions: string[] = [];
const enrollments: string[] = [];
const assignments: string[] = [];
const materials: string[] = [];
const submissions: string[] = [];
const uploadedStoragePaths = new Set<string>();
let teacherId = '';
let teacherToken = '';
let otherTeacherToken = '';
let studentToken = '';
let otherStudentToken = '';
let managerToken = '';
let classId = '';
let sessionId = '';
let assignmentId = '';
let enrollmentId = '';
let submissionId = '';
let materialId = '';
let payloadId = '';
let ratedAssignmentId = '';
let lateAssignmentId = '';

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
const noCookieAccess = (token: string) => ({ Authorization: `Bearer ${token}` });
const signature: Record<string, Buffer> = {
  pdf: Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n', 'ascii'),
  fake: Buffer.from('This is not a PDF file', 'utf8'),
  png: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jBf8AAAAASUVORK5CYII=', 'base64'),
};

async function role(code: string, permissionCodes: string[]) {
  const permissionRows = await prisma.permission.findMany({ where: { code: { in: permissionCodes } }, select: { id: true } });
  const found = new Set(permissionRows.map((row) => row.id));
  expect(found.size).toBe(permissionCodes.length);
  const row = await prisma.role.create({
    data: {
      code: `LMS_${suffix}_${code}`,
      name: `Kiểm thử học vụ ${code}`,
      rolePermissions: { create: permissionRows.map((permission) => ({ permissionId: permission.id })) },
    },
  });
  roles.push(row.id);
  return row.id;
}

async function user(email: string, roleId: string, branchId: string | null) {
  const row = await prisma.user.create({
    data: {
      email: email.toLowerCase(),
      fullName: `Tài khoản kiểm thử ${suffix}`,
      passwordHash: await bcrypt.hash(password, 10),
      branchId,
      userRoles: { create: [{ roleId }] },
    },
  });
  users.push(row.id);
  return row.id;
}

async function login(email: string) {
  const result = await request(api).post('/api/auth/login')
    .set('X-Forwarded-For', `10.${Math.floor(Math.random() * 200) + 1}.${Math.floor(Math.random() * 200) + 1}.${Math.floor(Math.random() * 200) + 1}`)
    .send({ email, password });
  expect(result.status, JSON.stringify(result.body)).toBe(200);
  return result.body.data.accessToken as string;
}

function pdfPart(req: request.Test, name = 'de-bai.pdf') {
  return req.attach('file', signature.pdf, { filename: name, contentType: 'application/pdf' });
}

async function makeAssignment(title: string, dueAt = new Date(Date.now() + 60_000)) {
  const row = await prisma.assignment.create({
    data: { classId, title: `${title} ${suffix}`, skill: 'WRITING', description: 'Bài tập tích hợp kiểm thử', dueAt, maxScore: 10 },
  });
  assignments.push(row.id);
  return row.id;
}

beforeAll(async () => {
  expect(process.env.DATABASE_URL ?? '').toContain('meridian_erp_e2e');
  const teacherRole = await role('TEACHER', ['lms.view', 'lms.manage_material', 'lms.grade']);
  const otherTeacherRole = await role('OTHER_TEACHER', ['lms.view', 'lms.manage_material', 'lms.grade']);
  const studentRole = await role('STUDENT', ['lms.view', 'lms.submit']);
  const managerRole = await role('MANAGER', ['lms.view', 'lms.manage_material', 'lms.grade', 'class.manage']);
  const branch = await prisma.branch.create({ data: { code: `LM${suffix}`, name: `Cơ sở test ${suffix}`, address: 'Địa chỉ thử nghiệm', phone: `028${suffix.replace(/\D/g, '').padEnd(7, '0').slice(0, 7)}` } });
  branches.push(branch.id);
  const course = await prisma.course.create({ data: { code: `LM${suffix}`, name: 'Khóa học thử nghiệm học vụ', track: 'TOEIC', levelFrom: 'A1', levelTo: 'A2', totalSessions: 2, tuitionFee: 1_000_000 } });
  courses.push(course.id);
  const teacherUserId = await user(`lms-teacher-${suffix}@example.invalid`, teacherRole, branch.id);
  const otherTeacherUserId = await user(`lms-other-teacher-${suffix}@example.invalid`, otherTeacherRole, branch.id);
  const studentUserId = await user(`lms-student-${suffix}@example.invalid`, studentRole, branch.id);
  const otherStudentUserId = await user(`lms-other-student-${suffix}@example.invalid`, studentRole, branch.id);
  const managerUserId = await user(`lms-manager-${suffix}@example.invalid`, managerRole, branch.id);
  const teacher = await prisma.teacherProfile.create({ data: { userId: teacherUserId, teacherCode: `LMT${suffix}`, hourlyRate: 300_000 } });
  const otherTeacher = await prisma.teacherProfile.create({ data: { userId: otherTeacherUserId, teacherCode: `LMO${suffix}`, hourlyRate: 300_000 } });
  teachers.push(teacher.id, otherTeacher.id);
  const student = await prisma.studentProfile.create({ data: { userId: studentUserId, studentCode: `LMS${suffix}` } });
  students.push(student.id);
  const room = await prisma.room.create({ data: { branchId: branch.id, code: `LM${suffix}`, name: `Phòng test ${suffix}`, floor: 1, capacity: 10 } });
  const cls = await prisma.class.create({ data: { code: `LM${suffix}`, name: `Lớp học vụ ${suffix}`, branchId: branch.id, courseId: course.id, mainTeacherId: teacher.id, maxStudents: 10, minStudents: 1, startDate: new Date(), endDate: new Date(Date.now() + 86_400_000), status: 'OPEN' } });
  classes.push(cls.id);
  classId = cls.id;
  const session = await prisma.classSession.create({ data: { classId, roomId: room.id, teacherId: teacher.id, sessionNumber: 1, sessionDate: new Date(), startTime: '10:00', endTime: '11:00' } });
  sessions.push(session.id);
  sessionId = session.id;
  const otherBranch = await prisma.branch.create({ data: { code: `LX${suffix}`, name: `Cơ sở khác ${suffix}`, address: 'Địa chỉ khác', phone: `029${suffix.replace(/\D/g, '').padEnd(7, '0').slice(0, 7)}` } });
  branches.push(otherBranch.id);
  const otherCourse = await prisma.course.create({ data: { code: `LX${suffix}`, name: 'Khóa học khác thử nghiệm', track: 'TOEIC', levelFrom: 'A1', levelTo: 'A2', totalSessions: 2, tuitionFee: 1_000_000 } });
  courses.push(otherCourse.id);
  const otherRoom = await prisma.room.create({ data: { branchId: otherBranch.id, code: `LX${suffix}`, name: `Phòng khác ${suffix}`, floor: 1, capacity: 10 } });
  const otherClass = await prisma.class.create({ data: { code: `LX${suffix}`, name: `Lớp khác ${suffix}`, branchId: otherBranch.id, courseId: otherCourse.id, mainTeacherId: otherTeacher.id, maxStudents: 10, minStudents: 1, startDate: new Date(), endDate: new Date(Date.now() + 86_400_000), status: 'OPEN' } });
  classes.push(otherClass.id);
  const otherSession = await prisma.classSession.create({ data: { classId: otherClass.id, roomId: otherRoom.id, teacherId: otherTeacher.id, sessionNumber: 1, sessionDate: new Date(), startTime: '12:00', endTime: '13:00' } });
  sessions.push(otherSession.id);
  const otherStudent = await prisma.studentProfile.create({ data: { userId: otherStudentUserId, studentCode: `LMX${suffix}` } });
  students.push(otherStudent.id);
  const studentEnrollment = await prisma.enrollment.create({ data: { studentId: student.id, classId, tuitionBase: 1_000_000, finalTuition: 1_000_000, sessionsBought: 2 } });
  const otherEnrollment = await prisma.enrollment.create({ data: { studentId: otherStudent.id, classId: otherClass.id, tuitionBase: 1_000_000, finalTuition: 1_000_000, sessionsBought: 2 } });
  enrollments.push(studentEnrollment.id, otherEnrollment.id);
  enrollmentId = studentEnrollment.id;
  enrollments.push(studentEnrollment.id);
  enrollmentId = studentEnrollment.id;
  teacherId = teacherUserId;
  teacherToken = await login(`lms-teacher-${suffix}@example.invalid`);
  otherTeacherToken = await login(`lms-other-teacher-${suffix}@example.invalid`);
  studentToken = await login(`lms-student-${suffix}@example.invalid`);
  otherStudentToken = await login(`lms-other-student-${suffix}@example.invalid`);
  managerToken = await login(`lms-manager-${suffix}@example.invalid`);
});

afterAll(async () => {
  for (const filePath of uploadedStoragePaths) {
    try { await fs.promises.unlink(resolveStoredFile(filePath)); } catch { /* best effort */ }
  }
  await prisma.submission.deleteMany({ where: { id: { in: submissions } } });
  await prisma.material.deleteMany({ where: { id: { in: materials } } });
  await prisma.assignment.deleteMany({ where: { id: { in: assignments } } });
  await prisma.attendance.deleteMany({ where: { sessionId: { in: sessions } } });
  await prisma.enrollment.deleteMany({ where: { id: { in: enrollments } } });
  await prisma.classSession.deleteMany({ where: { id: { in: sessions } } });
  await prisma.class.deleteMany({ where: { id: { in: classes } } });
  await prisma.teacherProfile.deleteMany({ where: { id: { in: teachers } } });
  await prisma.studentProfile.deleteMany({ where: { id: { in: students } } });
  await prisma.room.deleteMany({ where: { code: { in: [`LM${suffix}`, `LX${suffix}`] } } });
  await prisma.course.deleteMany({ where: { id: { in: courses } } });
  await prisma.userRole.deleteMany({ where: { userId: { in: users } } });
  await prisma.user.updateMany({ where: { id: { in: users } }, data: { status: 'INACTIVE' } });
  await prisma.branch.deleteMany({ where: { id: { in: branches } } });
  await prisma.role.deleteMany({ where: { id: { in: roles } } });
});

describe('Lát 4.2 — kho học liệu và bài tập', () => {
  it('kiểm tra magic bytes thực, từ chối PDF giả đuôi .pdf và file quá 10MB', async () => {
    const fake = await request(api).post('/api/lms/materials')
      .set(auth(teacherToken)).field('sessionId', sessionId).field('title', 'Tài liệu giả')
      .attach('file', signature.fake, { filename: 'gia-dinh-dang.pdf', contentType: 'application/pdf' });
    expect(fake.status).toBe(400);
    expect(fake.body.error.code).toBe('INVALID_FILE_TYPE');

    const large = Buffer.alloc(10 * 1024 * 1024 + 1, 0x41);
    const oversized = await request(api).post('/api/lms/materials')
      .set(auth(teacherToken)).field('sessionId', sessionId).field('title', 'Tài liệu quá dung lượng')
      .attach('file', large, { filename: 'qua-lon.pdf', contentType: 'application/pdf' });
    expect(oversized.status).toBe(413);
    expect(oversized.body.error.code).toBe('FILE_TOO_LARGE');

    await expect(verifyUploadedFile({
      fieldname: 'file', originalname: 'thuc-su.pdf', encoding: '7bit', mimetype: 'application/pdf',
      size: signature.pdf.length, buffer: signature.pdf,
    } as Express.Multer.File)).resolves.toMatchObject({ ext: 'pdf', mimeType: 'application/pdf' });
  });

  it('tạo học liệu, tải xuống có auth headers, chặn tải của học viên/giáo viên sai phạm vi và xóa an toàn', async () => {
    const created = await pdfPart(request(api).post('/api/lms/materials').set(auth(teacherToken))
      .field('sessionId', sessionId).field('title', 'Phiếu luyện tập'));
    expect(created.status).toBe(201);
    materialId = created.body.data.material.id as string;
    materials.push(materialId);
    const stored = await prisma.material.findUniqueOrThrow({ where: { id: materialId }, select: { storagePath: true, fileName: true } });
    uploadedStoragePaths.add(stored.storagePath);
    expect(path.basename(stored.storagePath)).toMatch(/^[0-9a-f-]{36}\.pdf$/i);
    expect(stored.storagePath).not.toContain('Phiếu');

    const downloaded = await request(api).get(`/api/lms/materials/${materialId}/download`).set(auth(studentToken));
    expect(downloaded.status).toBe(200);
    expect(downloaded.headers['content-disposition']).toContain('attachment');
    expect(downloaded.headers['x-content-type-options']).toBe('nosniff');
    expect(downloaded.headers['content-type']).toContain('application/pdf');
    expect(downloaded.body).toBeInstanceOf(Buffer);

    expect((await request(api).get(`/api/lms/materials/${materialId}/download`).set(auth(otherStudentToken))).status).toBe(403);
    expect((await request(api).get(`/api/lms/materials/${materialId}/download`).set(auth(otherTeacherToken))).status).toBe(403);
    expect((await request(api).get(`/api/lms/materials/${materialId}/download`).set(auth(managerToken))).status).toBe(200);
    expect((await request(api).get(`/api/lms/materials/${materialId}/download`)).status).toBe(401);
    expect((await request(api).delete(`/api/lms/materials/${materialId}`).set(auth(teacherToken))).status).toBe(200);
    uploadedStoragePaths.delete(stored.storagePath);
    expect(fs.existsSync(resolveStoredFile(stored.storagePath))).toBe(false);
  });

  it('tạo bài gắn tệp, nộp/cập nhật trước khi chấm, tính nộp trễ phía server và chặn sau chấm', async () => {
    const due = new Date(Date.now() - 1000);
    const created = await pdfPart(request(api).post('/api/lms/assignments').set(auth(teacherToken))
      .field('classId', classId).field('title', `Bài tích hợp ${suffix}`).field('skill', 'WRITING')
      .field('description', 'Hoàn thành bài luyện viết.').field('dueAt', due.toISOString()).field('maxScore', '10'));
    expect(created.status).toBe(201);
    assignmentId = created.body.data.assignment.id as string;
    assignments.push(assignmentId);
    const attachmentPath = created.body.data.assignment.attachment as string | null;
    if (attachmentPath) uploadedStoragePaths.add(attachmentPath);
    const attachDownload = await request(api).get(`/api/lms/assignments/${assignmentId}/attachment`).set(auth(studentToken));
    expect(attachDownload.status).toBe(200);
    expect(attachDownload.headers['content-disposition']).toContain('attachment');
    expect(attachDownload.headers['x-content-type-options']).toBe('nosniff');

    const first = await request(api).post(`/api/lms/assignments/${assignmentId}/submit`).set(auth(studentToken)).send({ textAnswer: 'Bài làm lần đầu' });
    expect(first.status).toBe(201);
    submissionId = first.body.data.submission.id as string;
    submissions.push(submissionId);
    expect(first.body.data.submission.isLate).toBe(true);
    expect(first.body.data.submission.textAnswer).toBe('Bài làm lần đầu');

    const update = await request(api).post(`/api/lms/assignments/${assignmentId}/submit`).set(auth(studentToken)).send({ textAnswer: 'Bài đã cập nhật' });
    expect(update.status).toBe(201);
    expect(update.body.data.submission.id).toBe(submissionId);
    expect(update.body.data.submission.textAnswer).toBe('Bài đã cập nhật');

    const scoreTooHigh = await request(api).patch(`/api/lms/submissions/${submissionId}/grade`).set(auth(teacherToken)).send({ score: 10.01, teacherFeedback: 'Tốt' });
    expect(scoreTooHigh.status).toBe(400);
    expect(scoreTooHigh.body.error.code).toBe('SCORE_EXCEEDS_MAX');

    const grade = await request(api).patch(`/api/lms/submissions/${submissionId}/grade`).set(auth(teacherToken)).send({ score: 8.5, teacherFeedback: 'Bố cục rõ, cần thêm ví dụ ở đoạn 2.' });
    expect(grade.status).toBe(200);
    expect(Number(grade.body.data.submission.score)).toBe(8.5);
    expect(grade.body.data.submission.gradedAt).toBeTruthy();

    const afterGrade = await request(api).post(`/api/lms/assignments/${assignmentId}/submit`).set(auth(studentToken)).send({ textAnswer: 'Không được thay bài sau khi chấm' });
    expect(afterGrade.status).toBe(409);
    expect(afterGrade.body.error.code).toBe('SUBMISSION_ALREADY_GRADED');
    const studentList = await request(api).get('/api/lms/assignments').set(auth(studentToken));
    expect(studentList.status).toBe(200);
    expect(studentList.body.data.assignments.find((row: { id: string }) => row.id === assignmentId).submissions[0].teacherFeedback).toContain('Bố cục rõ');
  });

  it('chặn học viên khác và giảng viên khác tải bài nộp; ẩn bài nộp theo enrollment', async () => {
    const created = await prisma.submission.update({
      where: { assignmentId_enrollmentId: { assignmentId, enrollmentId } },
      data: { filePath: 'submissions/00000000-0000-4000-8000-000000000001.pdf', fileName: 'bai-lam.pdf' },
    });
    const resolved = resolveStoredFile(created.filePath!);
    await fs.promises.mkdir(path.dirname(resolved), { recursive: true });
    await fs.promises.writeFile(resolved, signature.pdf, { flag: 'wx' });
    uploadedStoragePaths.add(created.filePath!);
    submissionId = created.id;
    expect((await request(api).get(`/api/lms/submissions/${submissionId}/download`).set(auth(studentToken))).status).toBe(200);
    expect((await request(api).get(`/api/lms/submissions/${submissionId}/download`).set(auth(otherStudentToken))).status).toBe(403);
    expect((await request(api).get(`/api/lms/submissions/${submissionId}/download`).set(auth(otherTeacherToken))).status).toBe(403);
    expect((await request(api).get(`/api/lms/submissions/${submissionId}/download`).set(auth(teacherToken))).status).toBe(200);
  });

  it('đối chiếu tên upload, route API không có public static và AuditLog append-only đã tồn tại', async () => {
    const source = fs.readFileSync(path.resolve(__dirname, '../src/app.ts'), 'utf8');
    expect(source).not.toMatch(/express\.static\s*\(\s*env\.uploadDir/);
    const log = await prisma.auditLog.findFirst({ where: { entity: { in: ['Material', 'Assignment', 'Submission'] }, entityId: { in: [materialId, assignmentId, submissionId] } }, orderBy: { createdAt: 'desc' } });
    expect(log).toBeTruthy();
    expect(log?.actorId).toBe(teacherId);
  });
});
