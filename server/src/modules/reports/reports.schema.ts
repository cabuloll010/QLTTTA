import { z } from 'zod';

const emptyToUndefined = (value: unknown) => (value === '' ? undefined : value);
const monthKey = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Tháng phải theo định dạng YYYY-MM');
const optionalDate = z.preprocess(emptyToUndefined, z.string().date().optional());

export const perspectives = ['SUPER_ADMIN', 'BRANCH_MANAGER', 'COUNSELOR', 'ACCOUNTANT', 'TEACHER', 'STUDENT'] as const;
export type Perspective = (typeof perspectives)[number];

export const dashboardQuerySchema = z.object({
  perspective: z.preprocess(emptyToUndefined, z.enum(perspectives).optional()),
  branchId: z.preprocess(emptyToUndefined, z.uuid().optional()),
  month: z.preprocess(emptyToUndefined, monthKey.optional()),
});

export const exportTypeSchema = z.enum(['classes', 'grades', 'payroll', 'debts', 'revenue']);
export type ExportType = z.infer<typeof exportTypeSchema>;

export const exportQuerySchema = z.object({
  format: z.enum(['xlsx', 'pdf']).default('xlsx'),
  branchId: z.preprocess(emptyToUndefined, z.uuid().optional()),
  monthKey: z.preprocess(emptyToUndefined, monthKey.optional()),
  from: optionalDate,
  to: optionalDate,
}).refine((value) => !value.from || !value.to || value.from <= value.to, { message: 'Khoảng ngày không hợp lệ' });

export type DashboardQuery = z.infer<typeof dashboardQuerySchema>;
export type ExportQuery = z.infer<typeof exportQuerySchema>;
