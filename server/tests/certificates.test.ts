import bcrypt from 'bcrypt';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';
import { closeCertificateBrowser } from '../src/modules/certificates/certificates.service';
import { env } from '../src/config/env';
import path from 'node:path';

const api = createApp();
const key = randomUUID().slice(0, 8).toUpperCase();
const password = 'CertTest!2026';
const roleIds: string[] = []; const userIds: string[] = []; const branchIds: string[] = []; const courseIds: string[] = []; const teacherIds: string[] = []; const studentIds: string[] = []; const classIds: string[] = []; const sessionIds: string[] = []; const enrollmentIds: string[] = []; const certificateIds: string[] = []; const pdfPaths: string[] = []; const roomIds: string[] = [];
let branchA = ''; let branchB = ''; let eligibleId = ''; let ineligibleId = ''; let teacherToken = ''; let branchManagerToken = ''; let branchBToken = ''; let studentToken = ''; let viewerToken = '';
async function role(code: string, permissions: string[]) { const found = await prisma.permission.findMany({ where: { code: { in: permissions } }, select: { id: true } }); expect(found).toHaveLength(permissions.length); const row = await prisma.role.create({ data: { code: `CERT_${key}_${code}`, name: `Kiểm thử chứng chỉ ${code}`, rolePermissions: { create: found.map(p => ({ permissionId: p.id })) } } }); roleIds.push(row.id); return row.id; }
const emailFor = (prefix: string) => `${prefix}.${key.toLowerCase()}@example.invalid`;
async function user(prefix: string, roleId: string, branchId: string | null) { const row = await prisma.user.create({ data: { email: emailFor(prefix).toLowerCase(), fullName: `Tài khoản chứng chỉ ${key}`, passwordHash: await bcrypt.hash(password, 10), branchId, userRoles: { create: [{ roleId }] } } }); userIds.push(row.id); return row.id; }
async function token(prefix: string) { const result = await request(api).post('/api/auth/login').set('X-Forwarded-For', `10.${Math.floor(Math.random()*200)+1}.${Math.floor(Math.random()*200)+1}.${Math.floor(Math.random()*200)+1}`).send({ email: emailFor(prefix), password }); expect(result.status, JSON.stringify(result.body)).toBe(200); return result.body.data.accessToken as string; }
const auth = (value: string) => ({ Authorization: `Bearer ${value}` });
async function fixtureClass(code: string, branchId: string, teacherId: string, courseId: string, studentUserId: string, present: boolean) {
  const student = await prisma.studentProfile.create({ data: { userId: studentUserId, studentCode: `CS${key}${studentIds.length + 1}` } }); studentIds.push(student.id);
  const cls = await prisma.class.create({ data: { code: `CERT-${key}-${code}`, name: `Lớp tốt nghiệp ${code}`, branchId, courseId, mainTeacherId: teacherId, maxStudents: 20, minStudents: 1, startDate: new Date(Date.now()-45*86400000), endDate: new Date(Date.now()-86400000), status: 'COMPLETED' } }); classIds.push(cls.id);
  const room = await prisma.room.create({ data: { branchId, code: `CR${key}${roomIds.length + 1}`, name: 'Phòng kiểm thử chứng chỉ', capacity: 20 } }); roomIds.push(room.id);
  const session = await prisma.classSession.create({ data: { classId: cls.id, roomId: room.id, teacherId, sessionNumber: 1, sessionDate: new Date(Date.now()-30*86400000), startTime: '18:00', endTime: '19:30', status: 'COMPLETED' } }); sessionIds.push(session.id);
  const enrollment = await prisma.enrollment.create({ data: { studentId: student.id, classId: cls.id, tuitionBase: 1000000, finalTuition: 1000000, sessionsBought: 1, sessionsUsed: 1, status: 'COMPLETED' } }); enrollmentIds.push(enrollment.id);
  await prisma.attendance.create({ data: { sessionId: session.id, enrollmentId: enrollment.id, status: present ? 'PRESENT' : 'ABSENT', method: 'MANUAL' } });
  if (present) {
    for (const [i, skill] of (['LISTENING','SPEAKING','READING','WRITING'] as const).entries()) await prisma.grade.create({ data: { enrollmentId: enrollment.id, assessment: `Kỳ cuối:${skill}`, skill, score: 8, weight: 25, recordedAt: new Date(Date.now()+i) } });
    await prisma.grade.create({ data: { enrollmentId: enrollment.id, assessment: 'Kỳ cuối:FINAL', score: 8, weight: 0 } });
  } else {
    for (const [i, skill] of (['LISTENING','SPEAKING','READING','WRITING'] as const).entries()) await prisma.grade.create({ data: { enrollmentId: enrollment.id, assessment: `Kỳ cuối:${skill}`, skill, score: 4, weight: 25, recordedAt: new Date(Date.now()+i) } });
  }
  return enrollment.id;
}

beforeAll(async () => {
  expect(process.env.DATABASE_URL ?? '').toContain('meridian_erp_e2e');
  const teacherRole = await role('TEACHER', ['certificate.view']); const managerRole = await role('MANAGER', ['certificate.view','certificate.issue','certificate.revoke']); const viewerRole = await role('VIEWER', ['certificate.view']); const noRole = await role('NONE', []);
  const a = await prisma.branch.create({ data: { code: `CA${key}`, name: 'Cơ sở chứng chỉ A', address: 'Địa chỉ thử nghiệm', phone: `027${key.replace(/\D/g,'').padEnd(7,'1').slice(0,7)}` } }); const b = await prisma.branch.create({ data: { code: `CB${key}`, name: 'Cơ sở chứng chỉ B', address: 'Địa chỉ thử nghiệm', phone: `028${key.replace(/\D/g,'').padEnd(7,'2').slice(0,7)}` } }); branchA = a.id; branchB = b.id; branchIds.push(a.id,b.id);
  const course = await prisma.course.create({ data: { code: `C${key}`, name: 'Tiếng Anh giao tiếp hoàn thành', track: 'COMMUNICATION', levelFrom: 'A1', levelTo: 'A2', totalSessions: 1, tuitionFee: 1000000, minPassScore: 6, minAttendance: 80 } }); courseIds.push(course.id);
  const teacherUserId = await user(`ct-${key}-teacher`, teacherRole, branchA); const teacher = await prisma.teacherProfile.create({ data: { userId: teacherUserId, teacherCode: `CT${key}`, hourlyRate: 1 } }); teacherIds.push(teacher.id);
  const managerUserId = await user(`ct-${key}-manager`, managerRole, branchA); const otherManagerUserId = await user(`ct-${key}-othermgr`, managerRole, branchB); await user(`ct-${key}-viewer`, viewerRole, branchA); const studentUserId = await user(`ct-${key}-student`, teacherRole, branchA); await user(`ct-${key}-outsider`, noRole, branchA);
  eligibleId = await fixtureClass('PASS', branchA, teacher.id, course.id, studentUserId, true);
  const failingStudentId = await user(`ct-${key}-failing`, teacherRole, branchA);
  ineligibleId = await fixtureClass('FAIL', branchA, teacher.id, course.id, failingStudentId, false);
  await fixtureClass('OTHER', branchB, (await prisma.teacherProfile.create({ data: { userId: otherManagerUserId, teacherCode: `CX${key}`, hourlyRate: 1 } })).id, course.id, otherManagerUserId, true);
  teacherToken = await token(`ct-${key}-teacher`); branchManagerToken = await token(`ct-${key}-manager`); branchBToken = await token(`ct-${key}-othermgr`); studentToken = await token(`ct-${key}-student`); viewerToken = await token(`ct-${key}-viewer`);
});

afterAll(async () => {
  await closeCertificateBrowser();
  for (const file of pdfPaths) await fs.unlink(file).catch(() => undefined);
  await prisma.auditLog.deleteMany({ where: { entity: 'Certificate', entityId: { in: certificateIds } } }).catch(() => undefined);
  await prisma.certificate.deleteMany({ where: { id: { in: certificateIds } } });
  await prisma.grade.deleteMany({ where: { enrollmentId: { in: enrollmentIds } } }); await prisma.attendance.deleteMany({ where: { sessionId: { in: sessionIds } } }); await prisma.enrollment.deleteMany({ where: { id: { in: enrollmentIds } } }); await prisma.classSession.deleteMany({ where: { id: { in: sessionIds } } }); await prisma.class.deleteMany({ where: { id: { in: classIds } } }); await prisma.room.deleteMany({ where: { id: { in: roomIds } } }); await prisma.teacherProfile.deleteMany({ where: { id: { in: teacherIds } } }); await prisma.studentProfile.deleteMany({ where: { id: { in: studentIds } } }); await prisma.course.deleteMany({ where: { id: { in: courseIds } } }); await prisma.userRole.deleteMany({ where: { userId: { in: userIds } } }); await prisma.user.updateMany({ where: { id: { in: userIds } }, data: { status: 'INACTIVE' } }); await prisma.branch.deleteMany({ where: { id: { in: branchIds } } }); await prisma.role.deleteMany({ where: { id: { in: roleIds } } });
});

describe('Chứng chỉ hoàn thành 4.5', () => {
  it('tính điều kiện từ điểm/chuyên cần, cấp QR PDF, xác thực công khai và thu hồi', async () => {
    const eligible = await request(api).get('/api/certificates/eligible-enrollments').set(auth(branchManagerToken));
    expect(eligible.status).toBe(200); expect(eligible.body.data.rows.find((row: { enrollmentId: string }) => row.enrollmentId === eligibleId).eligible).toBe(true); expect(eligible.body.data.rows.find((row: { enrollmentId: string }) => row.enrollmentId === ineligibleId).eligible).toBe(false);
    const missingGrades = await request(api).post('/api/certificates/issue').set(auth(branchManagerToken)).send({ enrollmentId: randomUUID() }); expect(missingGrades.status).toBe(404);
    const blocked = await request(api).post('/api/certificates/issue').set(auth(branchManagerToken)).send({ enrollmentId: ineligibleId }); expect(blocked.status).toBe(409); expect(blocked.body.error.code).toBe('GRADUATION_REQUIREMENTS_NOT_MET');
    expect((await request(api).post('/api/certificates/issue').set(auth(studentToken)).send({ enrollmentId: eligibleId })).status).toBe(403);
    expect((await request(api).get('/api/certificates').set(auth(teacherToken))).status).toBe(200); expect((await request(api).get('/api/certificates/eligible-enrollments').set(auth(viewerToken))).status).toBe(403); expect((await request(api).post('/api/certificates/issue').set(auth(teacherToken)).send({ enrollmentId: eligibleId })).status).toBe(403);
    const issued = await request(api).post('/api/certificates/issue').set(auth(branchManagerToken)).send({ enrollmentId: eligibleId }); expect(issued.status, JSON.stringify(issued.body)).toBe(201);
    const certificate = issued.body.data.certificate as { id: string; verifyCode: string; pdfAvailable: boolean; attendanceRate: string; finalScore: string; verifyUrl: string }; certificateIds.push(certificate.id);
    expect(certificate.pdfAvailable).toBe(true); expect(Number(certificate.attendanceRate)).toBe(100); expect(Number(certificate.finalScore)).toBe(8); expect(certificate.verifyUrl).toContain(`/verify/${certificate.verifyCode}`);
    const record = await prisma.certificate.findUniqueOrThrow({ where: { id: certificate.id }, select: { pdfPath: true, contentHash: true } }); expect(record.pdfPath).toBeTruthy(); const storedPath = path.resolve(env.uploadDir, record.pdfPath!); pdfPaths.push(storedPath); expect(storedPath.startsWith(path.resolve(env.uploadDir, 'certificates') + path.sep)).toBe(true); const pdf = await fs.readFile(storedPath); expect(pdf.subarray(0,5).toString()).toBe('%PDF-'); expect(record.contentHash).toMatch(/^[a-f0-9]{64}$/);
    const publicResult = await request(api).get(`/api/public/certificates/${certificate.verifyCode}`); expect(publicResult.status).toBe(200); expect(publicResult.body.data.valid).toBe(true); expect(publicResult.body.data.certificate.studentCode).toContain('CS');
    expect((await request(api).get(`/api/certificates/${certificate.id}/download`).set(auth(branchBToken))).status).toBe(403); expect((await request(api).get(`/api/certificates/${certificate.id}/download`).set(auth(studentToken))).status).toBe(200); expect((await request(api).get(`/api/certificates/${certificate.id}/download`).set(auth(branchManagerToken))).status).toBe(200);
    expect((await request(api).post(`/api/certificates/${certificate.id}/revoke`).set(auth(branchBToken)).send({ reason: 'Cấp nhầm' })).status).toBe(403);
    const revoked = await request(api).post(`/api/certificates/${certificate.id}/revoke`).set(auth(branchManagerToken)).send({ reason: 'Cấp nhầm do hồ sơ cần rà soát' }); expect(revoked.status).toBe(200);
    const revokedRow = await prisma.certificate.findUniqueOrThrow({ where: { id: certificate.id }, select: { revokedById: true } }); expect(revokedRow.revokedById).toBeTruthy();
    expect((await request(api).get(`/api/certificates/${certificate.id}/download`).set(auth(branchManagerToken))).status).toBe(410);
    const verifyRevoked = await request(api).get(`/api/public/certificates/${certificate.verifyCode}`); expect(verifyRevoked.body.data.valid).toBe(false); expect(verifyRevoked.body.data.certificate.status).toBe('REVOKED');
    expect((await request(api).post(`/api/certificates/${certificate.id}/revoke`).set(auth(branchManagerToken)).send({ reason: 'Thử lần hai' })).status).toBe(409);
    const reissueCandidate = await request(api).get('/api/certificates/eligible-enrollments').set(auth(branchManagerToken)); expect(reissueCandidate.body.data.rows.find((row: { enrollmentId: string }) => row.enrollmentId === eligibleId).certificate).toBeNull();
    const reissued = await request(api).post('/api/certificates/issue').set(auth(branchManagerToken)).send({ enrollmentId: eligibleId }); expect(reissued.status, JSON.stringify(reissued.body)).toBe(201);
    const fresh = reissued.body.data.certificate as { id: string; verifyCode: string }; expect(fresh.verifyCode).not.toBe(certificate.verifyCode);
    const freshRecord = await prisma.certificate.findUniqueOrThrow({ where: { id: fresh.id }, select: { pdfPath: true } }); if (freshRecord.pdfPath) pdfPaths.push(path.resolve(env.uploadDir, freshRecord.pdfPath));
    expect((await request(api).get(`/api/public/certificates/${certificate.verifyCode}`)).body.data.valid).toBe(false);
    expect((await request(api).get(`/api/public/certificates/${fresh.verifyCode}`)).body.data.valid).toBe(true);
    expect((await request(api).post('/api/certificates/issue').set(auth(branchManagerToken)).send({ enrollmentId: eligibleId })).status).toBe(409);
  });
  it('trả mã không tồn tại là không hợp lệ và kiểm tra Zod/RBAC', async () => {
    expect((await request(api).get('/api/public/certificates/UNKNOWN-CODE')).body.data.valid).toBe(false);
    expect((await request(api).get('/api/public/certificates/a;drop')).status).toBe(400);
    expect((await request(api).post('/api/certificates/issue').set(auth(branchManagerToken)).send({ enrollmentId: 'not-uuid' })).status).toBe(400);
    expect((await request(api).get('/api/certificates').set(auth(await token(`ct-${key}-outsider`)))).status).toBe(403);
    expect((await request(api).get('/api/certificates').set(auth(branchBToken))).body.data.rows.every((row: { enrollment: { branchId: string } }) => row.enrollment.branchId === branchB)).toBe(true);
  });
});
