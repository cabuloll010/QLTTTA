import { z } from 'zod';

export const certificateListQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(['VALID', 'REVOKED']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export const certificateIssueSchema = z.object({ enrollmentId: z.uuid() }).strict();
export const certificateRevokeSchema = z.object({ reason: z.string().trim().min(3).max(500) }).strict();
export type CertificateListQuery = z.infer<typeof certificateListQuerySchema>;
