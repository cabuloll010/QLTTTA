import http from 'node:http';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';
import { closeSocket, initializeSocket } from '../src/config/socket';
import { runAlertSweep } from '../src/jobs/alerts.job';
import { emitNotifications, notifyUsersInTx } from '../src/modules/support/support.service';

const api = createApp(); const key = randomUUID().slice(0, 8).toUpperCase(); const password = 'SupportTest!2026';
const roleIds: string[] = []; const userIds: string[] = []; const branchIds: string[] = []; const ticketIds: string[] = []; const courseIds: string[] = []; const classIds: string[] = []; const studentIds: string[] = []; const enrollmentIds: string[] = []; const invoiceIds: string[] = [];
let sweepStartedAt = new Date(); let branchId = ''; let studentUserId = ''; let supportUserId = ''; let managerUserId = ''; let studentToken = ''; let supportToken = ''; let managerToken = ''; let server: http.Server;
const email = (p: string) => `${p}.${key.toLowerCase()}@example.invalid`; const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
async function role(label: string, permissions: string[]) { const ps = await prisma.permission.findMany({ where: { code: { in: permissions } }, select: { id: true } }); expect(ps).toHaveLength(permissions.length); const r = await prisma.role.create({ data: { code: `SUP_${key}_${label}`, name: `Kiểm thử hỗ trợ ${label}`, rolePermissions: { create: ps.map(p => ({ permissionId: p.id })) } } }); roleIds.push(r.id); return r.id; }
async function user(prefix: string, roleId: string, branch: string | null) { const u = await prisma.user.create({ data: { email: email(prefix), fullName: `Tài khoản ${prefix} ${key}`, passwordHash: await bcrypt.hash(password, 10), branchId: branch, userRoles: { create: [{ roleId }] } } }); userIds.push(u.id); return u.id; }
async function login(prefix: string) { const r = await request(api).post('/api/auth/login').set('X-Forwarded-For', `10.${Math.floor(Math.random()*200)+1}.${Math.floor(Math.random()*200)+1}.${Math.floor(Math.random()*200)+1}`).send({ email: email(prefix), password }); expect(r.status).toBe(200); return r.body.data.accessToken as string; }

beforeAll(async () => {
  expect(process.env.DATABASE_URL ?? '').toContain('meridian_erp_e2e');
  const studentRole = await role('STUDENT', ['ticket.view', 'ticket.create', 'notification.view', 'notification.broadcast']);
  const supportRole = await role('SUPPORT', ['ticket.view', 'ticket.create', 'ticket.resolve', 'notification.view', 'notification.broadcast']);
  const managerRole = await role('MANAGER', ['ticket.view', 'ticket.resolve', 'notification.view', 'notification.broadcast', 'enrollment.approve']);
  const branch = await prisma.branch.create({ data: { code: `SU${key}`, name: 'Cơ sở hỗ trợ', address: '5 Đường Hỗ Trợ, TP.HCM', phone: '02837020001' } }); branchId = branch.id; branchIds.push(branch.id);
  studentUserId = await user('student', studentRole, branchId);
  supportUserId = await user('support', supportRole, branchId);
  managerUserId = await user('manager', managerRole, branchId);
  studentToken = await login('student'); supportToken = await login('support'); managerToken = await login('manager');
  server = http.createServer(createApp()); initializeSocket(server); await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
});

afterAll(async () => {
  await closeSocket(); await new Promise<void>((resolve) => server.close(() => resolve()));
  await prisma.auditLog.deleteMany({ where: { entity: 'Ticket', entityId: { in: ticketIds } } }).catch(() => undefined);
  await prisma.ticketMessage.deleteMany({ where: { ticketId: { in: ticketIds } } }); await prisma.ticket.deleteMany({ where: { id: { in: ticketIds } } });
  await prisma.notification.deleteMany({ where: { createdAt: { gte: sweepStartedAt }, OR: [{ userId: { in: userIds } }, { type: { startsWith: 'ALERT_' } }] } }).catch(() => undefined);
  await prisma.invoice.deleteMany({ where: { id: { in: invoiceIds } } }); await prisma.enrollment.deleteMany({ where: { id: { in: enrollmentIds } } }); await prisma.class.deleteMany({ where: { id: { in: classIds } } }); await prisma.teacherProfile.deleteMany({ where: { teacherCode: `ST${key}` } }); await prisma.course.deleteMany({ where: { id: { in: courseIds } } }); await prisma.studentProfile.deleteMany({ where: { id: { in: studentIds } } });
  await prisma.refreshToken.deleteMany({ where: { userId: { in: userIds } } }); await prisma.userRole.deleteMany({ where: { userId: { in: userIds } } }); await prisma.user.updateMany({ where: { id: { in: userIds } }, data: { status: 'INACTIVE' } }); await prisma.branch.deleteMany({ where: { id: { in: branchIds } } }); await prisma.role.deleteMany({ where: { id: { in: roleIds } } });
});

describe('Lát 5.5 — thông báo realtime, ticket hỗ trợ và job cảnh báo', () => {
  it('tạo ticket, phản hồi, cập nhật trạng thái, broadcast thông báo và đẩy Socket.IO', async () => {
    const socketAddress = server.address();
    const port = typeof socketAddress === 'object' && socketAddress ? socketAddress.port : 0;
    const { io } = await import('../../client/node_modules/socket.io-client/build/cjs/index.js');
    const socket = io(`http://127.0.0.1:${port}`, { auth: { token: studentToken }, transports: ['websocket'], reconnection: false });
    const received: unknown[] = [];
    socket.on('notification:new', (payload: unknown) => received.push(payload));
    await new Promise<void>((resolve, reject) => { socket.on('connect', () => resolve()); socket.on('connect_error', reject); });
    const created = await request(api).post('/api/tickets').set(auth(studentToken)).send({ category: 'TUITION', subject: 'Cần hỗ trợ hóa đơn học phí', content: 'Tôi muốn kiểm tra lại số tiền cần đóng trong kỳ này.', priority: 'HIGH' });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const ticket = created.body.data.ticket as { id: string; code: string; status: string; messages: Array<{ id: string }> }; ticketIds.push(ticket.id); expect(ticket.status).toBe('OPEN'); expect(ticket.messages).toHaveLength(1);
    expect((await request(api).get('/api/tickets').set(auth(studentToken))).body.data.rows.some((t: { id: string }) => t.id === ticket.id)).toBe(true);
    const reply = await request(api).post(`/api/tickets/${ticket.id}/messages`).set(auth(supportToken)).send({ content: 'Chúng tôi đã tiếp nhận và đang kiểm tra hóa đơn.' });
    expect(reply.status).toBe(201); expect(reply.body.data.status).toBe('IN_PROGRESS');
    const updated = await request(api).put(`/api/tickets/${ticket.id}`).set(auth(managerToken)).send({ status: 'RESOLVED', priority: 'NORMAL' }); expect(updated.status).toBe(200); expect(updated.body.data.ticket.status).toBe('RESOLVED');
    expect((await request(api).put(`/api/tickets/${ticket.id}`).set(auth(managerToken)).send({ status: 'OPEN' })).status).toBe(409);
    expect((await request(api).put(`/api/tickets/${ticket.id}`).set(auth(studentToken)).send({ status: 'CLOSED' })).status).toBe(403);
    const broadcast = await request(api).post('/api/notifications/broadcast').set(auth(managerToken)).send({ userIds: [studentUserId], type: 'ANNOUNCEMENT', title: 'Lịch nghỉ lễ', body: 'Trung tâm nghỉ lễ theo lịch thông báo.', channel: 'IN_APP' });
    expect(broadcast.status, JSON.stringify(broadcast.body)).toBe(200); expect(broadcast.body.data.created).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 150)); expect(received.length).toBeGreaterThanOrEqual(1);
    const list = await request(api).get('/api/notifications').set(auth(studentToken)); expect(list.body.data.unreadCount).toBeGreaterThanOrEqual(1);
    const read = await request(api).put('/api/notifications/read').set(auth(studentToken)).send({ all: true }); expect(read.status).toBe(200);
    socket.close();
  });

  it('chỉ nhân sự được phép của chi nhánh nhận ticket:new và không phát thông báo khi transaction rollback', async () => {
    const address = server.address(); const port = typeof address === 'object' && address ? address.port : 0;
    const { io } = await import('../../client/node_modules/socket.io-client/build/cjs/index.js');
    const supportSocket = io(`http://127.0.0.1:${port}`, { auth: { token: supportToken }, transports: ['websocket'], reconnection: false });
    const studentSocket = io(`http://127.0.0.1:${port}`, { auth: { token: studentToken }, transports: ['websocket'], reconnection: false });
    const supportTicketEvents: unknown[] = []; const studentTicketEvents: unknown[] = []; const rollbackEvents: unknown[] = []; const reviewEvents: unknown[] = [];
    supportSocket.on('ticket:new', (payload: unknown) => supportTicketEvents.push(payload));
    supportSocket.on('notification:new', (payload: unknown) => rollbackEvents.push(payload));
    studentSocket.on('ticket:new', (payload: unknown) => studentTicketEvents.push(payload));
    supportSocket.on('notification:new', (payload: unknown) => reviewEvents.push(payload));
    await Promise.all([supportSocket, studentSocket].map((socket) => new Promise<void>((resolve, reject) => { socket.on('connect', () => resolve()); socket.on('connect_error', reject); })));
    const created = await request(api).post('/api/tickets').set(auth(studentToken)).send({ category: 'OTHER', subject: 'Cần hỗ trợ phòng học chi nhánh', content: 'Máy chiếu trong phòng học bị lỗi cần kiểm tra.', priority: 'NORMAL' });
    expect(created.status, JSON.stringify(created.body)).toBe(201); ticketIds.push(created.body.data.ticket.id);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(supportTicketEvents).toHaveLength(1); expect(studentTicketEvents).toHaveLength(0); expect(reviewEvents).toHaveLength(1);
    reviewEvents.length = 0;
    await expect(prisma.$transaction(async (tx) => { await notifyUsersInTx(tx, [supportUserId], { type: 'ROLLBACK_TEST', title: 'Thông báo sẽ rollback', body: 'Không được phát ra client.' }); throw new Error('FORCE_ROLLBACK'); })).rejects.toThrow('FORCE_ROLLBACK');
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(reviewEvents).toHaveLength(0);
    const committed = await prisma.$transaction(async (tx) => notifyUsersInTx(tx, [supportUserId], { type: 'COMMIT_TEST', title: 'Thông báo sau commit', body: 'Chỉ phát sau khi transaction thành công.' }));
    emitNotifications(committed);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(reviewEvents).toHaveLength(1);
    supportSocket.close(); studentSocket.close();
  });

  it('job cảnh báo quét nhiều điều kiện và idempotent trong ngày', async () => {
    const studentRole = roleIds[0];
    const profile = await prisma.studentProfile.create({ data: { userId: studentUserId, studentCode: `SS${key}` } }); studentIds.push(profile.id);
    const course = await prisma.course.create({ data: { code: `SC${key}`, name: 'Khóa cảnh báo', track: 'COMMUNICATION', levelFrom: 'A1', levelTo: 'A2', totalSessions: 10, tuitionFee: 1000000 } }); courseIds.push(course.id);
    const teacherUser = await prisma.user.create({ data: { email: email('teacher'), fullName: `Giảng viên ${key}`, passwordHash: await bcrypt.hash(password, 10), branchId } }); userIds.push(teacherUser.id);
    const teacher = await prisma.teacherProfile.create({ data: { userId: teacherUser.id, teacherCode: `ST${key}`, hourlyRate: 200000 } });
    const cls = await prisma.class.create({ data: { code: `SCL-${key}`, name: 'Lớp cảnh báo', branchId, courseId: course.id, mainTeacherId: teacher.id, maxStudents: 10, minStudents: 5, startDate: new Date(Date.now() + 2*86400000), endDate: new Date(Date.now() + 20*86400000), status: 'OPEN' } }); classIds.push(cls.id);
    const enrollment = await prisma.enrollment.create({ data: { studentId: profile.id, classId: cls.id, tuitionBase: 1000000, finalTuition: 1000000, sessionsBought: 4, sessionsUsed: 2 } }); enrollmentIds.push(enrollment.id);
    const invoice = await prisma.invoice.create({ data: { invoiceNumber: `SI-${key}`, branchId, enrollmentId: enrollment.id, subtotal: 1000000, totalAmount: 1000000, dueDate: new Date(Date.now() - 86400000), status: 'OVERDUE' } }); invoiceIds.push(invoice.id);
    sweepStartedAt = new Date();
    const first = await runAlertSweep(new Date()); expect(first.counts.expiringEnrollments).toBeGreaterThanOrEqual(1); expect(first.counts.overdueTuition).toBeGreaterThanOrEqual(1); expect(first.counts.underfilledClasses).toBeGreaterThanOrEqual(1);
    const second = await runAlertSweep(new Date()); expect(second.createdNotifications).toBe(0);
    expect(studentRole).toBeTruthy();
  });
});
