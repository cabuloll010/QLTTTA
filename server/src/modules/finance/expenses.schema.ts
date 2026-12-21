import { z } from 'zod';

const emptyToUndefined = (value: unknown) => value === '' ? undefined : value;
const CATEGORIES = ['RENT', 'SALARY', 'UTILITY', 'MARKETING', 'MAINTENANCE', 'OTHER'] as const;
export const expenseListSchema = z.object({
  q: z.preprocess(emptyToUndefined, z.string().trim().max(100).optional()),
  branchId: z.preprocess(emptyToUndefined, z.uuid().optional()),
  category: z.preprocess(emptyToUndefined, z.enum(CATEGORIES).optional()),
  from: z.preprocess(emptyToUndefined, z.string().date().optional()),
  to: z.preprocess(emptyToUndefined, z.string().date().optional()),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
}).refine((value) => !value.from || !value.to || value.from <= value.to, { message: 'Khoảng ngày không hợp lệ' });
export const createExpenseSchema = z.object({
  branchId: z.uuid().optional(),
  category: z.enum(CATEGORIES),
  title: z.string().trim().min(3, 'Tên khoản chi quá ngắn').max(200),
  amount: z.number().positive().max(1000000000000),
  expenseDate: z.iso.datetime({ offset: true }).or(z.string().date()),
  note: z.string().trim().max(1000).optional(),
}).strict();
export const updateExpenseSchema = z.object({
  category: z.enum(CATEGORIES).optional(),
  title: z.string().trim().min(3).max(200).optional(),
  amount: z.number().positive().max(1000000000000).optional(),
  expenseDate: z.iso.datetime({ offset: true }).or(z.string().date()).optional(),
  note: z.string().trim().max(1000).nullable().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'Cần ít nhất một trường để cập nhật');
export const profitReportSchema = z.object({
  from: z.preprocess(emptyToUndefined, z.string().date().optional()),
  to: z.preprocess(emptyToUndefined, z.string().date().optional()),
  branchId: z.preprocess(emptyToUndefined, z.uuid().optional()),
  periodType: z.preprocess(emptyToUndefined, z.enum(['DAY', 'MONTH']).optional()),
  includeDraftPayroll: z.preprocess((value) => value === 'true' ? true : value === 'false' ? false : value, z.boolean().default(false)),
}).refine((value) => !value.from || !value.to || value.from <= value.to, { message: 'Khoảng ngày không hợp lệ' });
export type ExpenseListQuery = z.infer<typeof expenseListSchema>;
export type CreateExpenseInput = z.infer<typeof createExpenseSchema>;
export type UpdateExpenseInput = z.infer<typeof updateExpenseSchema>;
export type ProfitReportQuery = z.infer<typeof profitReportSchema>;
