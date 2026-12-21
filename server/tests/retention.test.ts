import bcrypt from 'bcrypt';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';

const api = createApp();
const key = randomUUID().slice(0, 7).toUpperCase();
const password = 'TestPassword!2026';
const roles: string[] = []; const users: string[] = []; const branches: string[] = []; const courses: string[] = []; const classes: string[] = []; const profiles: string[] = []; const enrollments: string[] = []; const leads: string[] = []; const activities: string[] = [];
let branchA = ''; let branchB = ''; let manager = ''; let noPermission = ''; let counselorA = ''; let counselorB = '';
async function role(code: string, permissionCodes: string[]) { const ps = await prisma.permission.findMany({ where: { code: { in: permissionCodes } }, select: { id: true } }); const r = await prisma.role.create({ data: { code: `RET_${code}_${key}`, name: `Kiểm thử ${code}`, rolePermissions: { create: ps.map(p => ({ permissionId: p.id })) } } }); roles.push(r.id); return r.id; }
async function user(email: string, roleId: string, branchId: string | null) { const u = await prisma.user.create({ data: { email: email.toLowerCase(), fullName: `Nhân sự kiểm thử ${key}`, passwordHash: await bcrypt.hash(password, 10), branchId, status: 'ACTIVE', userRoles: { create: [{ roleId }] } } }); users.push(u.id); return u.id; }
async function token(email: string) { const res = await request(api).post('/api/auth/login').set('X-Forwarded-For', `10.${Math.floor(Math.random() * 240) + 1}.${Math.floor(Math.random() * 240) + 1}.${Math.floor(Math.random() * 240) + 1}`).send({ email, password }); expect(res.status, JSON.stringify(res.body)).toBe(200); return res.body.data.accessToken as string; }
async function student(label: string, phone: string) { const u = await prisma.user.create({ data: { email: `ret-${label}-${key}@example.invalid`, phone, fullName: `Học viên tái đăng ký ${label} ${key}`, passwordHash: await bcrypt.hash(password, 10), branchId: branchA } }); users.push(u.id); const p = await prisma.studentProfile.create({ data: { userId: u.id, studentCode: `R${key}${randomUUID().slice(0, 5)}` } }); profiles.push(p.id); return p.id; }
async function classFor(code: string, endOffsetDays: number) { const c = await prisma.class.create({ data: { code: `RET-${key}-${code}`, name: `Lớp tái đăng ký ${code}`, branchId: branchA, courseId: courses[0], mainTeacherId: (await prisma.teacherProfile.findFirstOrThrow()).id, maxStudents: 30, minStudents: 1, startDate: new Date(), endDate: new Date(Date.now() + endOffsetDays * 86400000), status: 'OPEN' } }); classes.push(c.id); return c.id; }
async function enrollment(studentId: string, classId: string, bought: number, used: number) { const e = await prisma.enrollment.create({ data: { studentId, classId, tuitionBase: 1000000, finalTuition: 1000000, sessionsBought: bought, sessionsUsed: used } }); enrollments.push(e.id); return e.id; }
const headers = (t: string) => ({ Authorization: `Bearer ${t}` });

beforeAll(async () => {
  const adminRole = await role('MGR', ['crm.view', 'crm.update']); const viewerRole = await role('VIEW', ['crm.view']); const noRole = await role('NONE', []);
  const a = await prisma.branch.create({ data: { code: `RTA${key}`, name: `Cơ sở retention ${key}`, address: '1 Đường học', phone: `028${key.replace(/\D/g, '').padEnd(7, '0').slice(0, 7)}` } }); const b = await prisma.branch.create({ data: { code: `RTB${key}`, name: `Cơ sở retention B ${key}`, address: '2 Đường học', phone: `029${key.replace(/\D/g, '').padEnd(7, '0').slice(0, 7)}` } }); branchA = a.id; branchB = b.id; branches.push(a.id, b.id);
  manager = await user(`ret-mgr-${key}@example.invalid`, adminRole, branchA); counselorA = await user(`ret-a-${key}@example.invalid`, viewerRole, branchA); counselorB = await user(`ret-b-${key}@example.invalid`, viewerRole, branchB); noPermission = await user(`ret-no-${key}@example.invalid`, noRole, branchA);
  const c = await prisma.course.create({ data: { code: `RET-${key}`, name: `Khóa retention ${key}`, track: 'TOEIC', levelFrom: 'A1', levelTo: 'A2', totalSessions: 24, tuitionFee: 1000000 } }); courses.push(c.id);
  const nearClass = await classFor('NEAR', 30); const distantClass = await classFor('DISTANT', 90); const followClass = await classFor('FOLLOW', 90); const farClass = await classFor('FAR', 90);
  const p30 = await student('ba-muoi-ngay', `090${key.replace(/\D/g, '').padEnd(7, '1').slice(0, 7)}`); const e30 = await enrollment(p30, nearClass, 24, 20); enrollments.push(e30);
  const p4 = await student('bon-buoi', `091${key.replace(/\D/g, '').padEnd(7, '2').slice(0, 7)}`); const e4 = await enrollment(p4, distantClass, 24, 20); enrollments.push(e4);
  const pNext = await student('da-tiep-tuc', `092${key.replace(/\D/g, '').padEnd(7, '3').slice(0, 7)}`); await enrollment(pNext, distantClass, 24, 20); await enrollment(pNext, followClass, 24, 0);
  const pNoLead = await student('khong-lead', `093${key.replace(/\D/g, '').padEnd(7, '4').slice(0, 7)}`); await enrollment(pNoLead, distantClass, 24, 20);
  for (const [phone, label] of [[`090${key.replace(/\D/g, '').padEnd(7, '1').slice(0, 7)}`, '30'], [`091${key.replace(/\D/g, '').padEnd(7, '2').slice(0, 7)}`, '4']]) { const l = await prisma.lead.create({ data: { fullName: `Lead retention ${label} ${key}`, phone, branchId: branchA } }); leads.push(l.id); }
});

afterAll(async () => {
  await prisma.auditLog.deleteMany({ where: { OR: enrollments.map(id => ({ entity: 'Enrollment', entityId: id })) } });
  await prisma.leadActivity.deleteMany({ where: { leadId: { in: leads } } }); await prisma.enrollment.deleteMany({ where: { id: { in: enrollments } } }); await prisma.studentProfile.deleteMany({ where: { id: { in: profiles } } }); await prisma.lead.deleteMany({ where: { id: { in: leads } } }); await prisma.class.deleteMany({ where: { id: { in: classes } } }); await prisma.course.deleteMany({ where: { id: { in: courses } } }); await prisma.userRole.deleteMany({ where: { userId: { in: users } } }); await prisma.user.updateMany({ where: { id: { in: users } }, data: { status: 'INACTIVE' } }); await prisma.branch.deleteMany({ where: { id: { in: branches } } }); await prisma.role.deleteMany({ where: { id: { in: roles } } });
});

describe('CRM retention 3.6', () => {
  it('filters by 30 days or 4 sessions, excludes another valid enrollment; enforces RBAC and branch scope', async () => {
    const response = await request(api).get('/api/retention').set(headers(await token(`ret-mgr-${key}@example.invalid`)));
    expect(response.status).toBe(200); const rows = response.body.data.rows as Array<{ studentName: string; remainingSessions: number }>;
    expect(rows.map(r => r.studentName), JSON.stringify(rows)).toEqual(expect.arrayContaining([expect.stringContaining('ba-muoi-ngay'), expect.stringContaining('bon-buoi')])); expect(rows.some(r => r.studentName.includes('da-tiep-tuc'))).toBe(false);
    expect(response.body.data.stats.retainedStudents).toBeGreaterThanOrEqual(1);
    expect((await request(api).get('/api/retention').set(headers(await token(`ret-no-${key}@example.invalid`)))).status).toBe(403);
    expect((await request(api).get(`/api/retention?branchId=${branchB}`).set(headers(await token(`ret-a-${key}@example.invalid`)))).status).toBe(403);
    expect((await request(api).get('/api/retention').set(headers(await token(`ret-b-${key}@example.invalid`)))).body.data.rows).toHaveLength(0);
  });
  it('returns 409 without matched Lead, serializes CALL action, audits it and permits reset', async () => {
    const t = await token(`ret-mgr-${key}@example.invalid`); const response = await request(api).get('/api/retention').set(headers(t)); const rows = response.body.data.rows as Array<{ id: string; studentName: string; leadId: string | null }>;
    const noLead = rows.find(r => r.studentName.includes('khong-lead'))!; expect(noLead.leadId).toBeNull(); const missing = await request(api).post(`/api/retention/${noLead.id}/call`).set(headers(t)); expect(missing.status).toBe(409); expect(missing.body.error.code).toBe('LEAD_NOT_FOUND');
    const row = rows.find(r => r.studentName.includes('bon-buoi'))!; const outcomes = await Promise.all([request(api).post(`/api/retention/${row.id}/call`).set(headers(t)), request(api).post(`/api/retention/${row.id}/call`).set(headers(t))]); expect(outcomes.map(x => x.status).sort()).toEqual([201, 409]); const activityId = outcomes.find(x => x.status === 201)!.body.data.activity.id; activities.push(activityId); expect(await prisma.leadActivity.count({ where: { id: activityId, type: 'CALL' } })).toBe(1); expect(await prisma.auditLog.count({ where: { entity: 'Enrollment', entityId: row.id, action: 'RETENTION_CALL_CREATED' } })).toBe(1);
    expect((await request(api).post(`/api/retention/${row.id}/reset`).set(headers(t))).status).toBe(200); expect((await request(api).post(`/api/retention/${row.id}/call`).set(headers(t))).status).toBe(201);
    const otherBranch = await request(api).post(`/api/retention/${row.id}/reset`).set(headers(await token(`ret-b-${key}@example.invalid`))); expect(otherBranch.status).toBe(403);
  });
});
