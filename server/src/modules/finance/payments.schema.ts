import { z } from 'zod';
export const createVietQrSchema = z.object({ installmentId: z.uuid().optional() }).strict();
export const webhookSchema = z.object({ refCode: z.string().trim().min(8).max(64), amount: z.number().positive().max(1000000000000), transactionId: z.string().trim().min(3).max(100).optional(), paidAt: z.iso.datetime({ offset: true }).optional() }).strict();
export const refundSchema = z.object({ reason: z.string().trim().min(5).max(500) }).strict();
export type VietQrInput = z.infer<typeof createVietQrSchema>;
export type WebhookInput = z.infer<typeof webhookSchema>;
export type RefundInput = z.infer<typeof refundSchema>;
