import { z } from 'zod';

const dateParam = z.string().trim().optional().refine((value) => !value || !Number.isNaN(Date.parse(value)), {
  message: 'Ngày không hợp lệ',
});

export const auditQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  actorId: z.uuid().optional(),
  action: z.string().trim().min(1).max(100).optional(),
  from: dateParam,
  to: dateParam,
  sortBy: z.enum(['createdAt', 'action', 'entity']).default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
}).refine((query) => !query.from || !query.to || new Date(query.from) <= new Date(query.to), {
  path: ['to'],
  message: 'Ngày kết thúc phải sau ngày bắt đầu',
});

export const sessionsQuerySchema = z.object({
  userId: z.uuid({ message: 'Mã người dùng không hợp lệ' }).optional(),
});

export const revokeSessionSchema = z.object({
  sessionId: z.uuid({ message: 'Mã phiên không hợp lệ' }),
});

export type AuditQuery = z.infer<typeof auditQuerySchema>;
export type SessionsQuery = z.infer<typeof sessionsQuerySchema>;
export type RevokeSessionInput = z.infer<typeof revokeSessionSchema>;
