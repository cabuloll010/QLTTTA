import { randomBytes } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import type { Request } from 'express';
import { prisma } from '../../config/prisma';
import { emitToBranch, emitToUser, emitToUsers } from '../../config/socket';
import { env } from '../../config/env';
import type { AuthContext } from '../../middlewares/auth';
import { AppError } from '../../utils/apiResponse';
import { sendMail } from '../../utils/mailer';
import { metaFromRequest } from '../audit/audit.service';
import { auditInTx, isChainWide } from '../students/students.service';
import type { NotificationCreateInput, NotificationListQuery, NotificationReadInput, TicketCreateInput, TicketListQuery, TicketUpdateInput } from './support.schema';

const UUID_RE = /^[0-9a-f-]{36}$/i;
function isStaff(ctx: AuthContext) { return isChainWide(ctx) || ctx.permissions.has('ticket.resolve') || ctx.permissions.has('ticket.view') && (ctx.permissions.has('branch.manage') || ctx.permissions.has('class.manage') || ctx.permissions.has('system.view')); }
function branchScope(ctx: AuthContext, branchId: string | null, action = 'truy cập') { if (isChainWide(ctx)) return; if (!ctx.branchId || !branchId || ctx.branchId !== branchId) throw new AppError(403, 'FORBIDDEN', `Bạn không có quyền ${action} dữ liệu của chi nhánh khác`); }

const notificationSelect = { id: true, userId: true, type: true, title: true, body: true, channel: true, linkUrl: true, isRead: true, sentEmail: true, createdAt: true } as const;
function notificationView(row: Prisma.NotificationGetPayload<{ select: typeof notificationSelect }>) { return { ...row, createdAt: row.createdAt.toISOString() }; }

export async function listNotifications(ctx: AuthContext, query: NotificationListQuery) {
  if (!ctx.permissions.has('notification.view')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem thông báo');
  const where: Prisma.NotificationWhereInput = { userId: ctx.id, ...(query.unreadOnly ? { isRead: false } : {}) };
  const [rows, total, unread] = await prisma.$transaction([
    prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (query.page - 1) * query.limit, take: query.limit, select: notificationSelect }),
    prisma.notification.count({ where }),
    prisma.notification.count({ where: { userId: ctx.id, isRead: false } }),
  ]);
  return { rows: rows.map(notificationView), total, unreadCount: unread };
}

async function deliverNotification(input: { userIds: string[]; type: string; title: string; body: string; linkUrl?: string; channel: 'IN_APP' | 'EMAIL' | 'BOTH'; actorId: string | null; req: Request; audit?: boolean }) {
  const users = await prisma.user.findMany({ where: { id: { in: input.userIds }, status: 'ACTIVE' }, select: { id: true, email: true, fullName: true } });
  if (users.length === 0) return { created: 0, emailed: 0, rows: [] };
  const createdRows: Array<ReturnType<typeof notificationView>> = [];
  let emailed = 0;
  for (const user of users) {
    let sentEmail = false;
    if (input.channel === 'EMAIL' || input.channel === 'BOTH') {
      sentEmail = await sendMail({ to: user.email, subject: `[Meridian English] ${input.title}`, text: `Xin chào ${user.fullName},\n${input.body}\n${input.linkUrl ? `Xem thêm: ${env.PUBLIC_APP_URL.replace(/\/$/, '')}${input.linkUrl}` : ''}` });
      if (sentEmail) emailed += 1;
    }
    const row = await prisma.notification.create({ data: { userId: user.id, type: input.type, title: input.title, body: input.body, channel: input.channel, linkUrl: input.linkUrl ?? null, sentEmail }, select: notificationSelect });
    const view = notificationView(row);
    emitToUser(user.id, 'notification:new', view);
    createdRows.push(view);
  }
  if (input.audit && input.actorId) {
    await prisma.$transaction(async (tx) => { await auditInTx(tx, input.actorId as string, 'NOTIFICATION_BROADCAST', 'Notification', createdRows[0]?.id ?? 'batch', undefined, { type: input.type, recipientCount: createdRows.length, emailed, channel: input.channel, title: input.title }, metaFromRequest(input.req)); });
  }
  return { created: createdRows.length, emailed, rows: createdRows };
}

export async function broadcastNotification(ctx: AuthContext, input: NotificationCreateInput, req: Request) {
  if (!ctx.permissions.has('notification.broadcast')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền gửi thông báo');
  let userIds: string[] = [];
  if (input.userIds?.length) {
    const users = await prisma.user.findMany({ where: { id: { in: input.userIds } }, select: { id: true, branchId: true } });
    if (!isChainWide(ctx)) {
      if (!ctx.branchId) throw new AppError(403, 'FORBIDDEN', 'Tài khoản chưa được gán chi nhánh');
      if (users.some((user) => user.branchId !== ctx.branchId)) throw new AppError(403, 'FORBIDDEN', 'Không được gửi thông báo cho người dùng ngoài chi nhánh');
    }
    userIds = users.map((user) => user.id);
  } else if (input.branchId) {
    branchScope(ctx, input.branchId, 'gửi thông báo cho');
    userIds = (await prisma.user.findMany({ where: { branchId: input.branchId, status: 'ACTIVE' }, select: { id: true } })).map((user) => user.id);
  } else {
    if (!isChainWide(ctx)) throw new AppError(403, 'FORBIDDEN', 'Chỉ quản trị viên toàn chuỗi được gửi thông báo cho tất cả người dùng');
    userIds = (await prisma.user.findMany({ where: { status: 'ACTIVE' }, select: { id: true } })).map((user) => user.id);
  }
  if (userIds.length === 0) throw new AppError(409, 'NO_RECIPIENTS', 'Không có người nhận thông báo hợp lệ');
  return deliverNotification({ userIds, type: input.type, title: input.title, body: input.body, linkUrl: input.linkUrl, channel: input.channel, actorId: ctx.id, req, audit: true });
}

export async function markNotificationsRead(ctx: AuthContext, input: NotificationReadInput) {
  if (!ctx.permissions.has('notification.view')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền cập nhật thông báo');
  if (input.all) {
    const result = await prisma.notification.updateMany({ where: { userId: ctx.id, isRead: false }, data: { isRead: true } });
    return { updated: result.count };
  }
  const result = await prisma.notification.updateMany({ where: { userId: ctx.id, id: { in: input.notificationIds ?? [] }, isRead: false }, data: { isRead: true } });
  return { updated: result.count };
}

/** Tạo thông báo in-app trong transaction; trả về dữ liệu đã render để caller emit Socket.IO sau khi commit. */
export async function notifyUsersInTx(tx: Prisma.TransactionClient, userIds: string[], payload: { type: string; title: string; body: string; linkUrl?: string }) {
  const created: Array<ReturnType<typeof notificationView>> = [];
  for (const userId of [...new Set(userIds)]) {
    const row = await tx.notification.create({ data: { userId, type: payload.type, title: payload.title, body: payload.body, channel: 'IN_APP', linkUrl: payload.linkUrl ?? null }, select: notificationSelect });
    created.push(notificationView(row));
  }
  return created;
}
export function emitNotifications(rows: Array<ReturnType<typeof notificationView>>): void {
  for (const row of rows) emitToUser(row.userId, 'notification:new', row);
}

const ticketSelect = {
  id: true, code: true, openerId: true, assigneeId: true, category: true, subject: true, priority: true, status: true, createdAt: true, updatedAt: true,
  opener: { select: { id: true, fullName: true, email: true, branchId: true } },
  assignee: { select: { id: true, fullName: true, email: true } },
  messages: { orderBy: { createdAt: 'asc' as const }, select: { id: true, senderId: true, content: true, createdAt: true, sender: { select: { id: true, fullName: true, userRoles: { select: { role: { select: { code: true } } } } } } } },
} as const;
function ticketView(row: Prisma.TicketGetPayload<{ select: typeof ticketSelect }>) {
  return { ...row, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(), messages: row.messages.map((msg) => ({ ...msg, createdAt: msg.createdAt.toISOString(), sender: { id: msg.sender.id, fullName: msg.sender.fullName, roles: msg.sender.userRoles.map((r: { role: { code: string } }) => r.role.code) } })) };
}
const ticketListSelect = { ...ticketSelect, _count: { select: { messages: true } } } as const;
function ticketListView(row: Prisma.TicketGetPayload<{ select: typeof ticketListSelect }>) {
  const { _count, ...rest } = row; return { ...ticketView(rest), messageCount: _count.messages };
}
function ticketScopeWhere(ctx: AuthContext): Prisma.TicketWhereInput {
  if (isChainWide(ctx)) return {};
  if (ctx.permissions.has('ticket.resolve')) return ctx.branchId ? { OR: [{ opener: { branchId: ctx.branchId } }, { assigneeId: ctx.id }] } : { OR: [{ openerId: ctx.id }, { assigneeId: ctx.id }] };
  return { OR: [{ openerId: ctx.id }, { assigneeId: ctx.id }] };
}
function generateTicketCode(): string { return `TK-${new Date().getUTCFullYear().toString().slice(-2)}-${randomBytes(3).toString('hex').toUpperCase()}`; }

export async function listTickets(ctx: AuthContext, query: TicketListQuery) {
  if (!ctx.permissions.has('ticket.view') && !ctx.permissions.has('ticket.resolve')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem ticket');
  const where: Prisma.TicketWhereInput = {
    AND: [ticketScopeWhere(ctx), ...(query.status ? [{ status: query.status }] : []), ...(query.q ? [{ OR: [{ subject: { contains: query.q, mode: 'insensitive' as const } }, { code: { contains: query.q, mode: 'insensitive' as const } }] }] : [])],
  };
  const [rows, total] = await prisma.$transaction([
    prisma.ticket.findMany({ where, orderBy: [{ updatedAt: 'desc' }], skip: (query.page - 1) * query.limit, take: query.limit, select: ticketListSelect }),
    prisma.ticket.count({ where }),
  ]);
  return { rows: rows.map(ticketListView), total };
}

export async function createTicket(ctx: AuthContext, input: TicketCreateInput, req: Request) {
  if (!ctx.permissions.has('ticket.create')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền tạo ticket');
  const meta = metaFromRequest(req);
  try {
    const outcome = await prisma.$transaction(async (tx) => {
      const ticket = await tx.ticket.create({ data: { code: generateTicketCode(), openerId: ctx.id, category: input.category, subject: input.subject, priority: input.priority, status: 'OPEN', messages: { create: { senderId: ctx.id, content: input.content } } }, select: ticketListSelect });
      await auditInTx(tx, ctx.id, 'TICKET_CREATED', 'Ticket', ticket.id, undefined, { code: ticket.code, category: ticket.category, priority: ticket.priority, subject: ticket.subject }, meta);
      const managers = await tx.user.findMany({ where: { status: 'ACTIVE', branchId: ctx.branchId ?? undefined, userRoles: { some: { role: { rolePermissions: { some: { permission: { code: 'ticket.resolve' } } } } } } }, select: { id: true } });
      const notifications = await notifyUsersInTx(tx, managers.map((manager) => manager.id), { type: 'TICKET_CREATED', title: `Ticket mới: ${ticket.subject}`, body: `Khách ${ctx.fullName} vừa gửi yêu cầu hỗ trợ (${ticket.code}).`, linkUrl: '/support' });
      return { ticket: ticketListView(ticket), notifications };
    });
    emitNotifications(outcome.notifications);
    emitToBranch(ctx.branchId ?? 'all', 'ticket:new', { id: outcome.ticket.id, code: outcome.ticket.code, subject: outcome.ticket.subject, priority: outcome.ticket.priority });
    return { ticket: outcome.ticket };
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') return createTicket(ctx, input, req);
    throw error;
  }
}

async function loadTicket(ctx: AuthContext, ticketId: string) {
  if (!UUID_RE.test(ticketId)) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy ticket');
  const row = await prisma.ticket.findFirst({ where: { AND: [{ id: ticketId }, ticketScopeWhere(ctx)] }, select: ticketSelect });
  if (!row) {
    const exists = await prisma.ticket.findUnique({ where: { id: ticketId }, select: { id: true } });
    throw exists ? new AppError(403, 'FORBIDDEN', 'Bạn không có quyền truy cập ticket này') : new AppError(404, 'NOT_FOUND', 'Không tìm thấy ticket');
  }
  return row;
}
export async function getTicket(ctx: AuthContext, ticketId: string) { return { ticket: ticketView(await loadTicket(ctx, ticketId)) }; }

export async function addTicketMessage(ctx: AuthContext, ticketId: string, content: string, req: Request) {
  if (!ctx.permissions.has('ticket.create') && !ctx.permissions.has('ticket.resolve')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền phản hồi ticket');
  const ticket = await loadTicket(ctx, ticketId);
  if (ticket.status === 'CLOSED') throw new AppError(409, 'TICKET_CLOSED', 'Ticket đã đóng, không thể gửi thêm phản hồi');
  const outcome = await prisma.$transaction(async (tx) => {
    const message = await tx.ticketMessage.create({ data: { ticketId, senderId: ctx.id, content }, select: { id: true, senderId: true, content: true, createdAt: true } });
    const nextStatus = ticket.status === 'OPEN' && ticket.openerId !== ctx.id && ctx.permissions.has('ticket.resolve') ? 'IN_PROGRESS' : ticket.openerId === ctx.id && ticket.status === 'RESOLVED' ? 'OPEN' : ticket.status;
    await tx.ticket.update({ where: { id: ticketId }, data: { status: nextStatus, updatedAt: new Date() } });
    await auditInTx(tx, ctx.id, 'TICKET_MESSAGE_CREATED', 'Ticket', ticketId, { status: ticket.status }, { messageId: message.id, status: nextStatus }, metaFromRequest(req));
    const recipients = new Set<string>([ticket.openerId, ...(ticket.assigneeId ? [ticket.assigneeId] : [])]); recipients.delete(ctx.id);
    const notifications = await notifyUsersInTx(tx, [...recipients], { type: 'TICKET_REPLY', title: `Phản hồi mới cho ticket ${ticket.code}`, body: content.slice(0, 240), linkUrl: '/support' });
    return { message: { ...message, createdAt: message.createdAt.toISOString() }, status: nextStatus, notifications };
  });
  emitNotifications(outcome.notifications);
  emitToUsers([ticket.openerId, ...(ticket.assigneeId ? [ticket.assigneeId] : [])].filter((id) => id !== ctx.id), 'ticket:message', { ticketId, code: ticket.code, message: outcome.message });
  return { message: outcome.message, status: outcome.status };
}

export async function updateTicket(ctx: AuthContext, ticketId: string, input: TicketUpdateInput, req: Request) {
  if (!ctx.permissions.has('ticket.resolve')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xử lý ticket');
  const ticket = await loadTicket(ctx, ticketId);
  if (isChainWide(ctx)) { /* full chain access */ } else if (ctx.permissions.has('ticket.resolve')) branchScope(ctx, ticket.opener.branchId, 'xử lý ticket của');
  if (ticket.status === 'CLOSED' && input.status && input.status !== 'CLOSED') throw new AppError(409, 'TICKET_CLOSED', 'Ticket đã đóng, không thể mở lại');
  const allowed: Record<string, string[]> = { OPEN: ['IN_PROGRESS', 'CLOSED'], IN_PROGRESS: ['RESOLVED', 'CLOSED'], RESOLVED: ['CLOSED', 'IN_PROGRESS'], CLOSED: [] };
  if (input.status && input.status !== ticket.status && !allowed[ticket.status].includes(input.status)) throw new AppError(409, 'INVALID_TICKET_TRANSITION', `Không thể chuyển ticket từ ${ticket.status} sang ${input.status}`);
  if (input.assigneeId) {
    const assignee = await prisma.user.findUnique({ where: { id: input.assigneeId }, select: { id: true, status: true, branchId: true, userRoles: { select: { role: { select: { rolePermissions: { select: { permission: { select: { code: true } } } } } } } } } });
    if (!assignee || assignee.status !== 'ACTIVE') throw new AppError(404, 'ASSIGNEE_NOT_FOUND', 'Không tìm thấy người xử lý hợp lệ');
    if (!isChainWide(ctx) && assignee.branchId !== ctx.branchId) throw new AppError(403, 'FORBIDDEN', 'Không thể gán ticket cho người ngoài chi nhánh');
  }
  const outcome = await prisma.$transaction(async (tx) => {
    const row = await tx.ticket.update({ where: { id: ticketId }, data: { ...(input.status ? { status: input.status } : {}), ...(input.priority ? { priority: input.priority } : {}), ...(input.assigneeId !== undefined ? { assigneeId: input.assigneeId } : {}) }, select: ticketListSelect });
    await auditInTx(tx, ctx.id, 'TICKET_UPDATED', 'Ticket', ticketId, { status: ticket.status, assigneeId: ticket.assigneeId, priority: ticket.priority }, { status: row.status, assigneeId: row.assigneeId, priority: row.priority }, metaFromRequest(req));
    const notifications = await notifyUsersInTx(tx, [row.openerId], { type: 'TICKET_UPDATED', title: `Ticket ${row.code} đã cập nhật`, body: `Trạng thái hiện tại: ${row.status}.`, linkUrl: '/support' });
    return { row, notifications };
  });
  emitNotifications(outcome.notifications);
  emitToUser(outcome.row.openerId, 'ticket:updated', { id: outcome.row.id, code: outcome.row.code, status: outcome.row.status });
  return { ticket: ticketListView(outcome.row) };
}

export function supportConfigStatus() { return { smtpConfigured: env.isSmtpConfigured }; }
