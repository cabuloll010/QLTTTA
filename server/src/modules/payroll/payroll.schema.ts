import { z } from 'zod';

const emptyToUndefined = (value: unknown) => value === '' ? undefined : value;
const monthKey = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Tháng phải theo định dạng YYYY-MM');
export const payrollListSchema = z.object({
  monthKey: z.preprocess(emptyToUndefined, monthKey.optional()),
  branchId: z.preprocess(emptyToUndefined, z.uuid().optional()),
  status: z.preprocess(emptyToUndefined, z.enum(['DRAFT', 'REVIEWED', 'APPROVED', 'PAID']).optional()),
  q: z.preprocess(emptyToUndefined, z.string().trim().max(100).optional()),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export const teachingLogGenerateSchema = z.object({
  monthKey,
  branchId: z.uuid().optional(),
}).strict();
export const teachingLogUpdateSchema = z.object({
  role: z.enum(['MAIN', 'SUBSTITUTE', 'ASSISTANT']).optional(),
  hours: z.number().positive().max(24).optional(),
  rate: z.number().nonnegative().max(10000000).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'Cần ít nhất một trường để cập nhật');
export const payrollAdjustSchema = z.object({
  bonus: z.number().nonnegative().max(1000000000).default(0),
  deduction: z.number().nonnegative().max(1000000000).default(0),
  note: z.string().trim().max(1000).optional(),
}).strict();
export const payrollFinalizeSchema = z.object({ monthKey, branchId: z.uuid().optional() }).strict();
export const payrollStatusSchema = z.object({
  monthKey,
  status: z.enum(['REVIEWED', 'APPROVED', 'PAID']),
  branchId: z.uuid().optional(),
}).strict();
export type PayrollListQuery = z.infer<typeof payrollListSchema>;
export type TeachingLogGenerateInput = z.infer<typeof teachingLogGenerateSchema>;
export type TeachingLogUpdateInput = z.infer<typeof teachingLogUpdateSchema>;
export type PayrollAdjustInput = z.infer<typeof payrollAdjustSchema>;
