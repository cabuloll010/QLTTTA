import bcrypt from 'bcrypt';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';

const api = createApp();
const suffix = randomUUID().slice(0, 7).toUpperCase();
const password = 'TestPassword!2026';
const testIp = `10.${Math.floor(Math.random() * 250) + 1}.${Math.floor(Math.random() * 250) + 1}.${Math.floor(Math.random() * 250) + 1}`;

function http() {
  return {
    get: (url: string) => request(api).get(url).set('X-Forwarded-For', testIp),
    post: (url: string) => request(api).post(url).set('X-Forwarded-For', testIp),
    put: (url: string) => request(api).put(url).set('X-Forwarded-For', testIp),
    delete: (url: string) => request(api).delete(url).set('X-Forwarded-For', testIp),
  };
}

async function login(email: string): Promise<string> {
  const res = await http().post('/api/auth/login').send({ email, password });
  if (res.status !== 200 || !res.body.data?.accessToken) throw new Error(`Không đăng nhập được ${email}: ${res.status}`);
  return res.body.data.accessToken as string;
}

const roleIds: string[] = [];
const userIds: string[] = [];
const branchIds: string[] = [];
const courseIds: string[] = [];
const classIds: string[] = [];
const studentIds: string[] = [];

async function makeRole(code: string, permissionCodes: string[]): Promise<string> {
  const permissions = await prisma.permission.findMany({ where: { code: { in: permissionCodes } }, select: { id: true } });
  if (permissions.length !== permissionCodes.length) throw new Error(`Thiếu permission trong seed: ${permissionCodes.join(', ')}`);
  const role = await prisma.role.create({ data: { code, name: `Kiểm thử ${code}`, rolePermissions: { create: permissions.map((row) => ({ permissionId: row.id })) } } });
  roleIds.push(role.id);
  return role.id;
}

async function makeUser(email: string, roleId: string, branchId: string | null): Promise<string> {
  const user = await prisma.user.create({ data: {
    email, fullName: 'Tài khoản kiểm thử khóa học', passwordHash: await bcrypt.hash(password, 10), branchId,
    userRoles: { create: [{ roleId }] },
  } });
  userIds.push(user.id);
  return user.id;
}

let managerAId = '';
let managerAToken = '';
let managerBToken = '';
let viewerToken = '';
let noPermissionToken = '';
let branchAId = '';
let branchBId = '';
let courseId = '';
let courseWithOpenClassId = '';
let enrolledCourseId = '';
let teacherProfileId = '';
let studentProfileId = '';

beforeAll(async () => {
  const managerRoleId = await makeRole(`TEST_COURSE_MGR_${suffix}`, ['course.view', 'course.manage']);
  const viewerRoleId = await makeRole(`TEST_COURSE_VIEW_${suffix}`, ['course.view']);
  const branchA = await prisma.branch.create({ data: { code: `CR-A-${suffix}`, name: 'Cơ sở khóa học A', address: '1 Đường Khóa Học, TP.HCM', phone: '02837229921' } });
  const branchB = await prisma.branch.create({ data: { code: `CR-B-${suffix}`, name: 'Cơ sở khóa học B', address: '2 Đường Khóa Học, TP.HCM', phone: '02837229922' } });
  branchAId = branchA.id; branchBId = branchB.id; branchIds.push(branchA.id, branchB.id);

  const managerAEmail = `course-mgr-a-${randomUUID()}@example.invalid`;
  managerAId = await makeUser(managerAEmail, managerRoleId, branchA.id);
  const managerBEmail = `course-mgr-b-${randomUUID()}@example.invalid`;
  await makeUser(managerBEmail, managerRoleId, branchB.id);
  const viewerEmail = `course-viewer-${randomUUID()}@example.invalid`;
  await makeUser(viewerEmail, viewerRoleId, branchA.id);
  const noPermissionRoleId = await makeRole(`TEST_COURSE_NONE_${suffix}`, []);
  const noneEmail = `course-none-${randomUUID()}@example.invalid`;
  await makeUser(noneEmail, noPermissionRoleId, branchA.id);

  managerAToken = await login(managerAEmail);
  managerBToken = await login(managerBEmail);
  viewerToken = await login(viewerEmail);
  noPermissionToken = await login(noneEmail);

  const teacher = await prisma.user.create({
    data: { email: `course-teacher-${randomUUID()}@example.invalid`, fullName: 'Giảng viên kiểm thử khóa học', passwordHash: await bcrypt.hash(password, 10), branchId: branchA.id, userRoles: { create: [{ roleId: (await prisma.role.findUniqueOrThrow({ where: { code: 'TEACHER' } })).id }] } },
  });
  userIds.push(teacher.id);
  const teacherProfile = await prisma.teacherProfile.create({ data: { userId: teacher.id, teacherCode: `GV-TEST-${suffix}`, hourlyRate: 250000 } });
  teacherProfileId = teacherProfile.id;
  const student = await prisma.user.create({
    data: { email: `course-student-${randomUUID()}@example.invalid`, fullName: 'Học viên kiểm thử khóa học', passwordHash: await bcrypt.hash(password, 10), branchId: branchA.id, userRoles: { create: [{ roleId: (await prisma.role.findUniqueOrThrow({ where: { code: 'STUDENT' } })).id }] } },
  });
  userIds.push(student.id);
  const studentProfile = await prisma.studentProfile.create({ data: { userId: student.id, studentCode: `HV-TEST-${suffix}` } });
  studentProfileId = studentProfile.id;

  const course = await prisma.course.create({ data: {
    code: `TEST-COURSE-${suffix}`, name: 'Khóa học kiểm thử', track: 'COMMUNICATION', levelFrom: 'A1', levelTo: 'A2', totalSessions: 4, tuitionFee: 1000000,
  } });
  courseId = course.id; courseIds.push(course.id);
  const openCourse = await prisma.course.create({ data: {
    code: `TEST-OPEN-${suffix}`, name: 'Khóa đang mở kiểm thử', track: 'TOEIC', levelFrom: '350', levelTo: '550', totalSessions: 10, tuitionFee: 2000000,
  } });
  courseWithOpenClassId = openCourse.id; courseIds.push(openCourse.id);
  const openClass = await prisma.class.create({
    data: {
      code: `TEST-OPEN-CLASS-${suffix}`, name: 'Lớp đang mở kiểm thử', branchId: branchA.id, courseId: openCourse.id, mainTeacherId: teacherProfile.id,
      startDate: new Date('2027-01-01T00:00:00.000Z'), endDate: new Date('2027-06-01T00:00:00.000Z'), status: 'OPEN', maxStudents: 20,
    },
  });
  classIds.push(openClass.id);

  const enrolledCourse = await prisma.course.create({ data: {
    code: `TEST-ENROLLED-${suffix}`, name: 'Khóa đã ghi danh kiểm thử', track: 'IELTS', levelFrom: '4.0', levelTo: '5.0', totalSessions: 12, tuitionFee: 3000000,
  } });
  enrolledCourseId = enrolledCourse.id;
  courseIds.push(enrolledCourse.id);
  const enrolledClass = await prisma.class.create({
    data: {
      code: `TEST-ENROLLED-CLASS-${suffix}`, name: 'Lớp đã ghi danh kiểm thử', branchId: branchA.id, courseId: enrolledCourse.id, mainTeacherId: teacherProfile.id,
      startDate: new Date('2027-01-01T00:00:00.000Z'), endDate: new Date('2027-06-01T00:00:00.000Z'), status: 'COMPLETED', maxStudents: 20,
    },
  });
  classIds.push(enrolledClass.id);
  await prisma.enrollment.create({ data: {
    studentId: studentProfile.id, classId: enrolledClass.id, tuitionBase: 3000000, finalTuition: 3000000, sessionsBought: 12,
  } });
});

afterAll(async () => {
  await prisma.lessonPlan.deleteMany({ where: { courseId: { in: courseIds } } });
  await prisma.enrollment.deleteMany({ where: { classId: { in: classIds } } });
  await prisma.class.deleteMany({ where: { id: { in: classIds } } });
  if (studentProfileId) await prisma.studentProfile.delete({ where: { id: studentProfileId } });
  if (teacherProfileId) await prisma.teacherProfile.delete({ where: { id: teacherProfileId } });
  await prisma.course.deleteMany({ where: { id: { in: courseIds } } });
  await prisma.refreshToken.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.userRole.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.updateMany({ where: { id: { in: userIds } }, data: { status: 'INACTIVE' } });
  await prisma.branch.deleteMany({ where: { id: { in: branchIds } } });
  await prisma.role.deleteMany({ where: { id: { in: roleIds } } });
  await prisma.$disconnect();
});

describe('Khóa học & LessonPlan (2.3)', () => {
  it('seed có course.view/course.manage; catalog dùng chung toàn chuỗi, chỉ course.view được đọc', async () => {
    const seedPermissions = await prisma.permission.findMany({ where: { code: { in: ['course.view', 'course.manage'] } }, select: { code: true } });
    expect(seedPermissions.map((row) => row.code).sort()).toEqual(['course.manage', 'course.view']);
    expect((await http().get('/api/courses')).status).toBe(401);
    expect((await http().get('/api/courses').set('Authorization', `Bearer ${noPermissionToken}`)).status).toBe(403);

    const fromA = await http().get('/api/courses').set('Authorization', `Bearer ${managerAToken}`);
    const fromB = await http().get('/api/courses').set('Authorization', `Bearer ${managerBToken}`);
    expect(fromA.status).toBe(200);
    expect(fromB.status).toBe(200);
    expect(fromA.body.data.courses.some((course: { id: string }) => course.id === courseId)).toBe(true);
    expect(fromB.body.data.courses.some((course: { id: string }) => course.id === courseId)).toBe(true);

    const viewerWrite = await http().post('/api/courses').set('Authorization', `Bearer ${viewerToken}`).send({});
    expect(viewerWrite.status).toBe(403);
  });

  it('tạo khóa có validation, duplicate code 409 và ghi AuditLog', async () => {
    const code = `TEST-NEW-${suffix}`;
    const created = await http().post('/api/courses').set('Authorization', `Bearer ${managerAToken}`).send({
      code, name: 'Luyện nghe nền tảng', track: 'TOEIC', levelFrom: '250', levelTo: '450', totalSessions: 16, durationMinutes: 90, tuitionFee: 4800000,
    });
    expect(created.status).toBe(201);
    const id = created.body.data.course.id as string;
    courseIds.push(id);
    expect(created.body.data.course).toMatchObject({ code, totalSessions: 16, lessonPlanCount: 0, isActive: true });
    const audit = await prisma.auditLog.findFirst({ where: { actorId: managerAId, action: 'COURSE_CREATED', entityId: id } });
    expect(audit).not.toBeNull();

    const duplicate = await http().post('/api/courses').set('Authorization', `Bearer ${managerAToken}`).send({ code, name: 'Tên khác', track: 'TOEIC', levelFrom: '250', levelTo: '450', totalSessions: 16, tuitionFee: 1 });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('COURSE_CODE_EXISTS');
    const invalid = await http().post('/api/courses').set('Authorization', `Bearer ${managerAToken}`).send({ code: 'x', name: '', track: 'BAD', levelFrom: '', levelTo: '', totalSessions: 0, tuitionFee: -1 });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('LessonPlan CRUD giới hạn totalSessions; reorder qua tạm tránh unique conflict và chuẩn hóa thứ tự', async () => {
    const first = await http().post(`/api/courses/${courseId}/lesson-plans`).set('Authorization', `Bearer ${managerAToken}`).send({ title: 'Buổi 1: Nền tảng', objectives: 'Nắm mục tiêu', content: 'Nội dung A' });
    const second = await http().post(`/api/courses/${courseId}/lesson-plans`).set('Authorization', `Bearer ${managerAToken}`).send({ title: 'Buổi 2: Thực hành', objectives: 'Thực hành', content: 'Nội dung B' });
    const third = await http().post(`/api/courses/${courseId}/lesson-plans`).set('Authorization', `Bearer ${managerAToken}`).send({ title: 'Buổi 3: Củng cố', orderNo: 3 });
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(third.status).toBe(201);
    const ids = [first.body.data.lessonPlan.id, second.body.data.lessonPlan.id, third.body.data.lessonPlan.id] as string[];

    const duplicateOrder = await http().post(`/api/courses/${courseId}/lesson-plans`).set('Authorization', `Bearer ${managerAToken}`).send({ title: 'Trùng thứ tự', orderNo: 2 });
    expect(duplicateOrder.status).toBe(409);
    const overflow = await http().post(`/api/courses/${courseId}/lesson-plans`).set('Authorization', `Bearer ${managerAToken}`).send({ title: 'Buổi quá giới hạn', orderNo: 5 });
    expect(overflow.status).toBe(400);
    const overCount = await http().post(`/api/courses/${courseId}/lesson-plans`).set('Authorization', `Bearer ${managerAToken}`).send({ title: 'Buổi thứ năm' });
    expect(overCount.status).toBe(201);
    const fifthId = overCount.body.data.lessonPlan.id as string;
    ids.push(fifthId);
    const sixth = await http().post(`/api/courses/${courseId}/lesson-plans`).set('Authorization', `Bearer ${managerAToken}`).send({ title: 'Buổi vượt tổng' });
    expect(sixth.status).toBe(409);
    expect(sixth.body.error.code).toBe('LESSON_PLAN_LIMIT_REACHED');

    const reorderIds = [ids[1], ids[0], ids[3], ids[2]];
    const reordered = await http().put(`/api/courses/${courseId}/lesson-plans/reorder`).set('Authorization', `Bearer ${managerAToken}`).send({ orderedIds: reorderIds });
    expect(reordered.status).toBe(200);
    expect(reordered.body.data.course.lessonPlans.map((plan: { id: string; orderNo: number }) => [plan.id, plan.orderNo])).toEqual(reorderIds.map((id, index) => [id, index + 1]));
    const duplicateIds = await http().put(`/api/courses/${courseId}/lesson-plans/reorder`).set('Authorization', `Bearer ${managerAToken}`).send({ orderedIds: [ids[0], ids[0], ids[1], ids[2]] });
    expect(duplicateIds.status).toBe(400);

    const updated = await http().put(`/api/courses/${courseId}/lesson-plans/${ids[0]}`).set('Authorization', `Bearer ${managerAToken}`).send({ title: 'Buổi 1: Đã sửa' });
    expect(updated.status).toBe(200);
    expect(updated.body.data.lessonPlan.title).toBe('Buổi 1: Đã sửa');

    const reduceBelowPlans = await http().put(`/api/courses/${courseId}`).set('Authorization', `Bearer ${managerAToken}`).send({ totalSessions: 3 });
    expect(reduceBelowPlans.status).toBe(409);
    expect((await prisma.course.findUniqueOrThrow({ where: { id: courseId } })).totalSessions).toBe(4);

    const deleteOne = await http().delete(`/api/courses/${courseId}/lesson-plans/${ids[2]}`).set('Authorization', `Bearer ${managerAToken}`);
    expect(deleteOne.status).toBe(200);
    const details = await http().get(`/api/courses/${courseId}`).set('Authorization', `Bearer ${managerAToken}`);
    expect(details.body.data.course.lessonPlans.map((plan: { orderNo: number }) => plan.orderNo)).toEqual([1, 2, 3]);
  });

  it('cấu trúc không sửa khi có lớp PLANNED/OPEN/ONGOING; có ghi danh thì không xóa, chỉ tắt kích hoạt', async () => {
    const locked = await http().put(`/api/courses/${courseWithOpenClassId}`).set('Authorization', `Bearer ${managerAToken}`).send({ totalSessions: 12 });
    expect(locked.status).toBe(409);
    expect(locked.body.error.code).toBe('COURSE_HAS_OPEN_CLASSES');

    const courseIdsBefore = await prisma.course.findUniqueOrThrow({ where: { id: courseWithOpenClassId } });
    expect(courseIdsBefore.totalSessions).toBe(10);

    const deleteInUse = await http().delete(`/api/courses/${enrolledCourseId}`).set('Authorization', `Bearer ${managerAToken}`);
    expect(deleteInUse.status).toBe(409);
    expect(deleteInUse.body.error.code).toBe('COURSE_IN_USE');

    const deactivate = await http().put(`/api/courses/${enrolledCourseId}`).set('Authorization', `Bearer ${managerAToken}`).send({ isActive: false });
    expect(deactivate.status).toBe(200);
    expect(deactivate.body.data.course.isActive).toBe(false);
  });
});
