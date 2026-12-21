import { z } from 'zod';

const emptyToUndefined = (value: unknown) => value === '' ? undefined : value;
export const invoiceListSchema = z.object({
  q: z.preprocess(emptyToUndefined, z.string().trim().max(100).optional()),
  status: z.preprocess(emptyToUndefined, z.enum(['UNPAID', 'PARTIAL', 'PAID', 'OVERDUE', 'CANCELLED', 'REFUNDED']).optional()),
  branchId: z.preprocess(emptyToUndefined, z.uuid().optional()),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  sortBy: z.enum(['createdAt', 'dueDate', 'totalAmount', 'paidAmount', 'status', 'invoiceNumber']).default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});
export const createInvoiceSchema = z.object({
  enrollmentId: z.uuid(),
  installmentCount: z.number().int().min(1).max(12).default(1),
  firstDueDate: z.iso.datetime({ offset: true }).optional(),
  intervalDays: z.number().int().min(1).max(365).default(30),
  note: z.string().trim().max(500).optional(),
}).strict();
export const receiptEmailSchema = z.object({ email: z.email().optional() }).strict();
export type InvoiceListQuery = z.infer<typeof invoiceListSchema>;
export type CreateInvoiceInput = z.infer<typeof createInvoiceSchema>;
export type ReceiptEmailInput = z.infer<typeof receiptEmailSchema>;
