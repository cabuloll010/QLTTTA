import type { Request } from 'express';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../utils/apiResponse';
import type { AuthContext } from '../../middlewares/auth';
import type { AuditQuery } from './audit.schema';

/**
 * AuditLog chỉ được INSERT và SELECT. Không thêm hàm update/delete.
 * Bảng AuditLog đã có trigger PostgreSQL chặn UPDATE/DELETE (server/sql/readonly_ai_views.sql).
 */

export interface AuditMeta {
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface AuditEntry {
  actorId?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  meta?: AuditMeta;
}

export function metaFromRequest(req: Request): AuditMeta {
  return {
    ipAddress: req.ip ?? null,
    userAgent: req.get('user-agent') ?? null,
  };
}

export async function writeAudit(entry: AuditEntry): Promise<void> {
  await prisma.auditLog.create({
    data: {
      actorId: entry.actorId ?? null,
      action: entry.action,
      entity: entry.entity,
      entityId: entry.entityId ?? null,
      beforeJson: entry.before === undefined ? undefined : (entry.before as Prisma.InputJsonValue),
      afterJson: entry.after === undefined ? undefined : (entry.after as Prisma.InputJsonValue),
      ipAddress: entry.meta?.ipAddress ?? null,
      userAgent: entry.meta?.userAgent ?? null,
    },
  });
}

const SENSITIVE_KEY = /password|passwd|secret|token|authorization|cookie|backup.?code|credential|api.?key|private.?key|otp|totp|hash/i;
const SENSITIVE_VALUE = /^(?:\$2[aby]\$|[a-f0-9]{64}$)/i;
const MAX_JSON_DEPTH = 8;
const MAX_STRING_LENGTH = 4000;

/** Sanitizes arbitrary before/after JSON before it is rendered in the security console. */
export function sanitizeAuditValue(value: unknown, depth = 0): unknown {
  if (depth > MAX_JSON_DEPTH) return '[Đã lược bỏ: dữ liệu quá sâu]';
  if (value === null || typeof value === 'boolean' || typeof value === 'number') return value;
  if (typeof value === 'string') {
    if (SENSITIVE_VALUE.test(value)) return '[Đã ẩn]';
    return value.length > MAX_STRING_LENGTH ? `${value.slice(0, MAX_STRING_LENGTH)}… [đã rút gọn]` : value;
  }
  if (Array.isArray(value)) return value.slice(0, 100).map((item) => sanitizeAuditValue(item, depth + 1));
  if (typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      result[key] = SENSITIVE_KEY.test(key) ? '[Đã ẩn]' : sanitizeAuditValue(child, depth + 1);
    }
    return result;
  }
  return undefined;
}

function safeJson(value: Prisma.JsonValue | null): unknown {
  return value === null ? null : sanitizeAuditValue(value);
}

export interface AuditViewItem {
  id: string;
  actor: { id: string; fullName: string; email: string } | null;
  action: string;
  entity: string;
  entityId: string | null;
  before: unknown;
  after: unknown;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
}

export async function listAuditLogs(query: AuditQuery): Promise<{ items: AuditViewItem[]; total: number }> {
  const from = query.from ? new Date(query.from) : undefined;
  const to = query.to
    ? /^\d{4}-\d{2}-\d{2}$/.test(query.to)
      ? new Date(`${query.to}T23:59:59.999Z`)
      : new Date(query.to)
    : undefined;

  const where: Prisma.AuditLogWhereInput = {
    ...(query.actorId ? { actorId: query.actorId } : {}),
    ...(query.action ? { action: { contains: query.action, mode: 'insensitive' } } : {}),
    ...(from || to ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
  };

  const sortOrder = query.sortOrder;
  const orderBy: Prisma.AuditLogOrderByWithRelationInput[] =
    query.sortBy === 'createdAt'
      ? [{ createdAt: sortOrder }, { id: sortOrder }]
      : [{ [query.sortBy]: sortOrder }, { id: 'desc' }];

  const [rows, total] = await prisma.$transaction([
    prisma.auditLog.findMany({
      where,
      orderBy,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
      select: {
        id: true,
        actorId: true,
        actor: { select: { id: true, fullName: true, email: true } },
        action: true,
        entity: true,
        entityId: true,
        beforeJson: true,
        afterJson: true,
        ipAddress: true,
        userAgent: true,
        createdAt: true,
      },
    }),
    prisma.auditLog.count({ where }),
  ]);

  const items = rows.map((row) => ({
    id: row.id,
    actor: row.actor,
    action: row.action,
    entity: row.entity,
    entityId: row.entityId,
    before: safeJson(row.beforeJson),
    after: safeJson(row.afterJson),
    ipAddress: row.ipAddress,
    userAgent: row.userAgent,
    createdAt: row.createdAt,
  }));
  return { items, total };
}

export async function listAuditActors(): Promise<Array<{ id: string; fullName: string; email: string; count: number }>> {
  const grouped = await prisma.auditLog.groupBy({
    by: ['actorId'],
    where: { actorId: { not: null } },
    _count: { _all: true },
    orderBy: { _count: { actorId: 'desc' } },
    take: 100,
  });
  const ids = grouped.map((row) => row.actorId).filter((id): id is string => Boolean(id));
  const users = await prisma.user.findMany({
    where: { id: { in: ids } },
    select: { id: true, fullName: true, email: true },
  });
  const userMap = new Map(users.map((u) => [u.id, u]));
  return grouped
    .map((row) => {
      const user = row.actorId ? userMap.get(row.actorId) : undefined;
      if (!user) return null;
      return { ...user, count: row._count._all };
    })
    .filter((row): row is { id: string; fullName: string; email: string; count: number } => row !== null);
}

export interface SessionView {
  id: string;
  userId: string;
  user: { id: string; fullName: string; email: string };
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  status: 'ACTIVE' | 'REVOKED' | 'EXPIRED';
}

export async function listSessions(ctx: AuthContext, requestedUserId?: string): Promise<SessionView[]> {
  const targetUserId = requestedUserId ?? ctx.id;
  if (targetUserId !== ctx.id && (!ctx.roles.includes('SUPER_ADMIN') || !ctx.permissions.has('audit.manage'))) {
    throw new AppError(403, 'FORBIDDEN', 'Chỉ Quản trị viên toàn hệ thống có quyền audit.manage mới được xem phiên người dùng khác');
  }

  const rows = await prisma.refreshToken.findMany({
    where: { userId: targetUserId },
    orderBy: { createdAt: 'desc' },
    take: 100,
    select: {
      id: true,
      userId: true,
      user: { select: { id: true, fullName: true, email: true } },
      ipAddress: true,
      userAgent: true,
      createdAt: true,
      expiresAt: true,
      revokedAt: true,
      // Deliberately never select or return tokenHash.
    },
  });
  const now = Date.now();
  return rows.map((row) => ({
    ...row,
    status: row.revokedAt ? 'REVOKED' : row.expiresAt.getTime() <= now ? 'EXPIRED' : 'ACTIVE',
  }));
}

export async function revokeSession(
  ctx: AuthContext,
  sessionId: string,
  req: Request,
): Promise<{ revoked: boolean; ownerId: string }> {
  const row = await prisma.refreshToken.findUnique({
    where: { id: sessionId },
    select: { id: true, userId: true, revokedAt: true, user: { select: { id: true, fullName: true, email: true } } },
  });
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy phiên đăng nhập');
  if (row.userId !== ctx.id && (!ctx.roles.includes('SUPER_ADMIN') || !ctx.permissions.has('audit.manage'))) {
    throw new AppError(403, 'FORBIDDEN', 'Chỉ Quản trị viên toàn hệ thống có quyền audit.manage mới được thu hồi phiên người dùng khác');
  }
  if (row.revokedAt) return { revoked: false, ownerId: row.userId };

  await prisma.refreshToken.update({ where: { id: row.id }, data: { revokedAt: new Date() } });
  await writeAudit({
    actorId: ctx.id,
    action: 'SESSION_REVOKED',
    entity: 'RefreshToken',
    entityId: row.id,
    after: { ownerId: row.userId, ownerEmail: row.user.email },
    meta: metaFromRequest(req),
  });
  return { revoked: true, ownerId: row.userId };
}
