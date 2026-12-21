import bcrypt from 'bcrypt';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';

const api = createApp();
const suffix = randomUUID().slice(0, 8).toUpperCase();
const password = 'GradeTest!2026';
const users: string[] = [];
const roles: string[] = [];
let branchId = '';
let courseId = '';
let teacherUserId = '';
let otherTeacherUserId = '';
let studentUserId = '';
let otherStudentUserId = '';
let teacherProfileId = '';
let otherTeacherProfileId = '';
let studentProfileId = '';
let otherStudentProfileId = '';
let classId = '';
let otherClassId = '';
let enrollmentId = '';
let otherEnrollmentId = '';
let teacherToken = '';
let otherTeacherToken = '';
let studentToken = '';
let otherStudentToken = '';
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
async function makeRole(code: string, permissions: string[]) {
  const found = await prisma.permission.findMany({ where: { code: { in: permissions } }, select: { id: true } });
  expect(found).toHaveLength(permissions.length);
  const role = await prisma.role.create({ data: { code: `GRADE_${suffix}_${code}`, name: `Kiểm thử bảng điểm ${code}`, rolePermissions: { create: found.map((permission) => ({ permissionId: permission.id })) } } });
  roles.push(role.id); return role.id;
}
async function makeUser(email: string, roleId: string) {
  const user = await prisma.user.create({ data: { email, fullName: `Tài khoản ${suffix}`, passwordHash: await bcrypt.hash(password, 10), branchId, userRoles: { create: [{ roleId }] } } });
  users.push(user.id); return user.id;
}
async function login(email: string) {
  const result = await request(api).post('/api/auth/login').set('X-Forwarded-For', `10.${Math.floor(Math.random() * 200) + 1}.${Math.floor(Math.random() * 200) + 1}.${Math.floor(Math.random() * 200) + 1}`).send({ email, password });
  expect(result.status).toBe(200); return result.body.data.accessToken as string;
}
beforeAll(async () => {
  expect(process.env.DATABASE_URL ?? '').toContain('meridian_erp_e2e');
  const teacherRole = await makeRole('TEACHER', ['lms.view', 'lms.grade']);
  const studentRole = await makeRole('STUDENT', ['lms.view']);
  const branch = await prisma.branch.create({ data: { code: `G${suffix}`, name: 'Cơ sở kiểm thử bảng điểm', address: 'Địa chỉ thử nghiệm', phone: `027${suffix.replace(/\D/g, '').padEnd(7, '0').slice(0, 7)}` } }); branchId = branch.id;
  const course = await prisma.course.create({ data: { code: `G${suffix}`, name: 'Khóa kiểm thử bảng điểm', track: 'TOEIC', levelFrom: 'A1', levelTo: 'A2', totalSessions: 4, tuitionFee: 1_000_000 } }); courseId = course.id;
  teacherUserId = await makeUser(`g.teacher.${suffix.toLowerCase()}@example.invalid`, teacherRole);
  otherTeacherUserId = await makeUser(`g.other.${suffix.toLowerCase()}@example.invalid`, teacherRole);
  teacherProfileId = (await prisma.teacherProfile.create({ data: { userId: teacherUserId, teacherCode: `GT${suffix}`, hourlyRate: 1 } })).id;
  otherTeacherProfileId = (await prisma.teacherProfile.create({ data: { userId: otherTeacherUserId, teacherCode: `GX${suffix}`, hourlyRate: 1 } })).id;
  studentUserId = await makeUser(`g.student.${suffix.toLowerCase()}@example.invalid`, studentRole);
  otherStudentUserId = await makeUser(`g.otherstudent.${suffix.toLowerCase()}@example.invalid`, studentRole);
  studentProfileId = (await prisma.studentProfile.create({ data: { userId: studentUserId, studentCode: `GS${suffix}` } })).id;
  otherStudentProfileId = (await prisma.studentProfile.create({ data: { userId: otherStudentUserId, studentCode: `GO${suffix}` } })).id;
  classId = (await prisma.class.create({ data: { code: `G${suffix}`, name: 'Lớp kiểm thử bảng điểm', branchId, courseId, mainTeacherId: teacherProfileId, maxStudents: 10, minStudents: 1, startDate: new Date(), endDate: new Date(Date.now() + 86400000), status: 'OPEN' } })).id;
  otherClassId = (await prisma.class.create({ data: { code: `GX${suffix}`, name: 'Lớp khác kiểm thử', branchId, courseId, mainTeacherId: otherTeacherProfileId, maxStudents: 10, minStudents: 1, startDate: new Date(), endDate: new Date(Date.now() + 86400000), status: 'OPEN' } })).id;
  enrollmentId = (await prisma.enrollment.create({ data: { studentId: studentProfileId, classId, tuitionBase: 1_000_000, finalTuition: 1_000_000, sessionsBought: 4 } })).id;
  otherEnrollmentId = (await prisma.enrollment.create({ data: { studentId: otherStudentProfileId, classId: otherClassId, tuitionBase: 1_000_000, finalTuition: 1_000_000, sessionsBought: 4 } })).id;
  teacherToken = await login(`g.teacher.${suffix.toLowerCase()}@example.invalid`); otherTeacherToken = await login(`g.other.${suffix.toLowerCase()}@example.invalid`); studentToken = await login(`g.student.${suffix.toLowerCase()}@example.invalid`); otherStudentToken = await login(`g.otherstudent.${suffix.toLowerCase()}@example.invalid`);
});
afterAll(async () => {
  await prisma.communication.deleteMany({ where: { enrollmentId: { in: [enrollmentId, otherEnrollmentId] } } });
  await prisma.enrollment.deleteMany({ where: { id: { in: [enrollmentId, otherEnrollmentId] } } });
  await prisma.class.deleteMany({ where: { id: { in: [classId, otherClassId] } } });
  await prisma.teacherProfile.deleteMany({ where: { id: { in: [teacherProfileId, otherTeacherProfileId] } } });
  await prisma.studentProfile.deleteMany({ where: { id: { in: [studentProfileId, otherStudentProfileId] } } });
  await prisma.userRole.deleteMany({ where: { userId: { in: users } } });
  await prisma.user.updateMany({ where: { id: { in: users } }, data: { status: 'INACTIVE' } });
  await prisma.branch.deleteMany({ where: { id: branchId } }); await prisma.course.deleteMany({ where: { id: courseId } }); await prisma.role.deleteMany({ where: { id: { in: roles } } });
});
describe('Lát 4.4 — bảng điểm và sổ liên lạc', () => {
  it('tính trọng số, lưu điểm, gửi/đọc sổ liên lạc và chặn IDOR', async () => {
    const body = { period: 'Kỳ 1', listening: 8, speaking: 7, reading: 9, writing: 6, weights: { listening: 25, speaking: 25, reading: 25, writing: 25 }, midterm: 8, final: 7, participation: 10, remark: 'Tiến bộ đều.' };
    const invalid = await request(api).put(`/api/lms/grades/${enrollmentId}`).set(auth(teacherToken)).send({ ...body, weights: { listening: 30, speaking: 30, reading: 30, writing: 30 } });
    expect(invalid.status).toBe(400);
    const saved = await request(api).put(`/api/lms/grades/${enrollmentId}`).set(auth(teacherToken)).send(body);
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.data.grade.weightedTotal).toBe(7.5);
    expect((await request(api).put(`/api/lms/grades/${enrollmentId}`).set(auth(otherTeacherToken)).send(body)).status).toBe(403);
    expect((await request(api).get(`/api/lms/grades?enrollmentId=${enrollmentId}`).set(auth(otherStudentToken))).status).toBe(403);
    const sent = await request(api).post(`/api/lms/grades/${enrollmentId}/communications`).set(auth(teacherToken)).send({ period: 'Kỳ 1', summary: 'Tiến bộ tốt, tiếp tục luyện nói.' });
    expect(sent.status).toBe(201);
    const own = await request(api).get(`/api/lms/grades?enrollmentId=${enrollmentId}`).set(auth(studentToken));
    expect(own.status).toBe(200); expect(own.body.data.records[0].communications).toHaveLength(1);
    const communicationId = sent.body.data.communication.id as string;
    expect((await request(api).patch(`/api/lms/grades/communications/${communicationId}/read`).set(auth(otherStudentToken))).status).toBe(403);
    const read = await request(api).patch(`/api/lms/grades/communications/${communicationId}/read`).set(auth(studentToken));
    expect(read.status).toBe(200); expect(read.body.data.communication.readAt).toBeTruthy();
    const ownGrades = await request(api).get('/api/lms/grades').set(auth(studentToken));
    expect(ownGrades.body.data.records[0].grades[0].total).toBe(7.5);
  });
});
