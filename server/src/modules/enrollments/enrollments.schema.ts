import { z } from 'zod';

const emptyToUndefined = (value: unknown) => (value === '' ? undefined : value);
const optionalUuid = (message: string) => z.preprocess(emptyToUndefined, z.uuid(message).optional());
const optionalVoucherCode = z.preprocess(
  emptyToUndefined,
  z
    .string()
    .trim()
    .min(1, 'Vui lòng nhập mã ưu đãi')
    .max(32, 'Mã ưu đãi tối đa 32 ký tự')
    .transform((value) => value.toUpperCase())
    .optional(),
);

export const enrollmentStatusEnum = z.enum(['ACTIVE', 'RESERVED', 'TRANSFERRED', 'COMPLETED', 'DROPPED']);

export const createEnrollmentSchema = z
  .object({
    classId: z.uuid('Mã lớp học không hợp lệ'),
    studentId: optionalUuid('Mã học viên không hợp lệ'),
    leadId: optionalUuid('Mã Lead không hợp lệ'),
    voucherCode: optionalVoucherCode,
    note: z.preprocess(emptyToUndefined, z.string().trim().max(500, 'Ghi chú tối đa 500 ký tự').optional()),
  })
  .refine((value) => Number(Boolean(value.studentId)) + Number(Boolean(value.leadId)) === 1, {
    message: 'Chọn đúng một học viên có sẵn hoặc một Lead để chuyển ghi danh',
    path: ['studentId'],
  });

export const enrollmentListQuerySchema = z.object({
  q: z.preprocess(emptyToUndefined, z.string().trim().max(100).optional()),
  status: z.preprocess(emptyToUndefined, enrollmentStatusEnum.optional()),
  classId: optionalUuid('Mã lớp học không hợp lệ'),
  branchId: optionalUuid('Mã chi nhánh không hợp lệ'),
  studentId: optionalUuid('Mã học viên không hợp lệ'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  sortBy: z.enum(['enrolledAt', 'updatedAt', 'finalTuition', 'status']).default('enrolledAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

export const createRequestSchema = z
  .object({
    type: z.enum(['RESERVE', 'TRANSFER', 'MAKEUP', 'DROP'], { message: 'Loại yêu cầu không hợp lệ' }),
    reason: z
      .string()
      .trim()
      .min(3, 'Lý do phải có ít nhất 3 ký tự')
      .max(500, 'Lý do tối đa 500 ký tự'),
    toClassId: optionalUuid('Mã lớp đích không hợp lệ'),
    effectiveDate: z.preprocess(
      emptyToUndefined,
      z.iso.datetime({ offset: true, message: 'Ngày hiệu lực không hợp lệ' }).optional(),
    ),
  })
  .superRefine((value, ctx) => {
    if (value.type === 'TRANSFER' && !value.toClassId) {
      ctx.addIssue({ code: 'custom', path: ['toClassId'], message: 'Chuyển lớp cần chọn lớp đích' });
    }
    if ((value.type === 'RESERVE' || value.type === 'DROP') && value.toClassId) {
      ctx.addIssue({ code: 'custom', path: ['toClassId'], message: 'Loại yêu cầu này không nhận lớp đích' });
    }
  });

export const requestListQuerySchema = z.object({
  q: z.preprocess(emptyToUndefined, z.string().trim().max(100).optional()),
  status: z.preprocess(emptyToUndefined, z.enum(['SUBMITTED', 'MANAGER_REVIEWED', 'APPROVED', 'REJECTED', 'CANCELLED']).optional()),
  type: z.preprocess(emptyToUndefined, z.enum(['RESERVE', 'TRANSFER', 'MAKEUP', 'DROP']).optional()),
  enrollmentId: optionalUuid('Mã ghi danh không hợp lệ'),
  branchId: optionalUuid('Mã chi nhánh không hợp lệ'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  sortBy: z.enum(['createdAt', 'updatedAt', 'status', 'type']).default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

export const reviewRequestSchema = z.object({
  decision: z.enum(['REVIEW', 'REJECT']).default('REVIEW'),
  note: z.preprocess(emptyToUndefined, z.string().trim().max(500, 'Ghi chú tối đa 500 ký tự').optional()),
});

export const approveRequestSchema = z.object({
  decision: z.enum(['APPROVE', 'REJECT'], { message: 'Quyết định duyệt không hợp lệ' }),
  note: z.preprocess(emptyToUndefined, z.string().trim().max(500, 'Ghi chú tối đa 500 ký tự').optional()),
});

export type CreateEnrollmentInput = z.infer<typeof createEnrollmentSchema>;
export type EnrollmentListQuery = z.infer<typeof enrollmentListQuerySchema>;
export type CreateRequestInput = z.infer<typeof createRequestSchema>;
export type RequestListQuery = z.infer<typeof requestListQuerySchema>;
export type ReviewRequestInput = z.infer<typeof reviewRequestSchema>;
export type ApproveRequestInput = z.infer<typeof approveRequestSchema>;
