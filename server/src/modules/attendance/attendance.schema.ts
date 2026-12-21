import { z } from 'zod';

const uuid = z.string().uuid();
export const sessionParamsSchema = z.object({ sessionId: uuid });
export const qrCheckinSchema = z.object({ sessionId: uuid, token: z.string().min(32).max(128) });
export const manualAttendanceSchema = z.object({ status: z.enum(['PRESENT', 'LATE', 'ABSENT', 'EXCUSED']), note: z.string().trim().max(500).nullable().optional() });
export const sessionLogSchema = z.object({ topic: z.string().trim().max(300).nullable().optional(), homeworkNote: z.string().trim().max(2000).nullable().optional(), teacherRemark: z.string().trim().max(2000).nullable().optional() });
export const sessionListQuerySchema = z.object({ from: z.string().date().optional(), to: z.string().date().optional() }).refine(v => !v.from || !v.to || v.from <= v.to, 'Khoảng ngày không hợp lệ');
export const attendanceListQuerySchema = z.object({ sessionId: uuid });
export type ManualAttendanceInput = z.infer<typeof manualAttendanceSchema>;
export type SessionLogInput = z.infer<typeof sessionLogSchema>;
export type SessionListQuery = z.infer<typeof sessionListQuerySchema>;
