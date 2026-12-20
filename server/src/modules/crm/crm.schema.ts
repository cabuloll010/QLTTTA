import { z } from 'zod';

const emptyToUndefined = (value: unknown) => value === '' ? undefined : value;

export const leadListQuerySchema = z.object({
  q: z.preprocess(emptyToUndefined, z.string().trim().max(100).optional()),
  status: z.preprocess(emptyToUndefined, z.enum(['NEW', 'CONTACTED', 'TEST_SCHEDULED', 'TESTED', 'ENROLLED', 'LOST']).optional()),
  source: z.preprocess(emptyToUndefined, z.enum(['WEBSITE', 'FACEBOOK', 'GOOGLE', 'REFERRAL', 'WALK_IN', 'EVENT']).optional()),
  counselorId: z.preprocess(emptyToUndefined, z.uuid('Mã tư vấn viên không hợp lệ').optional()),
  branchId: z.preprocess(emptyToUndefined, z.uuid('Mã chi nhánh không hợp lệ').optional()),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  sortBy: z.enum(['createdAt', 'updatedAt', 'fullName', 'phone', 'source', 'status']).default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

export const updateLeadSchema = z.object({
  status: z.enum(['NEW', 'CONTACTED', 'TEST_SCHEDULED', 'TESTED', 'ENROLLED', 'LOST']).optional(),
  counselorId: z.uuid('Mã tư vấn viên không hợp lệ').nullable().optional(),
  branchId: z.uuid('Mã chi nhánh không hợp lệ').nullable().optional(),
  lostReason: z.string().trim().min(3, 'Lý do mất khách quá ngắn').max(500).nullable().optional(),
  note: z.string().trim().max(2000).nullable().optional(),
}).refine((value) => Object.keys(value).length > 0, { message: 'Cần ít nhất một trường để cập nhật' });

export const createLeadActivitySchema = z.object({
  type: z.enum(['CALL', 'EMAIL', 'NOTE']),
  content: z.string().trim().min(3, 'Nội dung chăm sóc quá ngắn').max(2000, 'Nội dung chăm sóc quá dài'),
  nextStep: z.iso.datetime({ offset: true, message: 'Thời điểm cần theo dõi tiếp không hợp lệ' }).optional(),
});

export type LeadListQuery = z.infer<typeof leadListQuerySchema>;
export type UpdateLeadInput = z.infer<typeof updateLeadSchema>;
export type CreateLeadActivityInput = z.infer<typeof createLeadActivitySchema>;
