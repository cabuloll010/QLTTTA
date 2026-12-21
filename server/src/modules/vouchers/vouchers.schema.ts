import { z } from 'zod';

const emptyToUndefined = (value: unknown) => (value === '' ? undefined : value);

const optionalUuid = (message: string) =>
  z.preprocess(emptyToUndefined, z.uuid(message).optional());

const optionalBoolean = z.preprocess(
  (value) => {
    if (value === '' || value === undefined) return undefined;
    if (value === 'true' || value === true) return true;
    if (value === 'false' || value === false) return false;
    return value;
  },
  z.boolean({ message: 'Giá trị boolean không hợp lệ' }).optional(),
);

const voucherCode = z
  .string()
  .trim()
  .min(3, 'Mã ưu đãi phải có ít nhất 3 ký tự')
  .max(32, 'Mã ưu đãi tối đa 32 ký tự')
  .transform((value) => value.toUpperCase())
  .refine((value) => /^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(value), {
    message: 'Mã ưu đãi chỉ gồm chữ, số, gạch ngang hoặc gạch dưới',
  });

const moneySchema = z
  .number()
  .finite('Giá trị tiền không hợp lệ')
  .max(1_000_000_000_000, 'Giá trị tiền vượt mức cho phép');

const voucherFields = {
  name: z
    .string()
    .trim()
    .min(3, 'Tên ưu đãi phải có ít nhất 3 ký tự')
    .max(160, 'Tên ưu đãi tối đa 160 ký tự'),
  branchId: z.uuid('Mã chi nhánh không hợp lệ').nullable().optional(),
  courseId: z.uuid('Mã khóa học không hợp lệ').nullable().optional(),
  discountType: z.enum(['PERCENT', 'FIXED_AMOUNT'], {
    message: 'Loại giảm giá không hợp lệ',
  }),
  discountValue: moneySchema.positive('Giá trị giảm phải lớn hơn 0'),
  minOrderAmount: moneySchema
    .min(0, 'Giá trị đơn tối thiểu không được âm')
    .default(0),
  maxDiscount: moneySchema
    .positive('Mức giảm tối đa phải lớn hơn 0')
    .nullable()
    .optional(),
  usageLimit: z
    .number()
    .int('Tổng lượt dùng phải là số nguyên')
    .min(1, 'Tổng lượt dùng tối thiểu là 1')
    .max(1_000_000, 'Tổng lượt dùng tối đa là 1.000.000'),
  startsAt: z.iso.datetime({ offset: true, message: 'Thời gian bắt đầu không hợp lệ' }),
  endsAt: z.iso.datetime({ offset: true, message: 'Thời gian kết thúc không hợp lệ' }),
  isActive: z.boolean().optional(),
  isCombo: z.boolean().optional(),
};

export const createVoucherSchema = z.object({
  code: voucherCode,
  ...voucherFields,
});

export const updateVoucherSchema = z
  .object(voucherFields)
  .partial()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Cần ít nhất một trường để cập nhật',
  });

export const voucherListQuerySchema = z.object({
  q: z.preprocess(emptyToUndefined, z.string().trim().max(100).optional()),
  state: z.preprocess(
    emptyToUndefined,
    z.enum(['ACTIVE', 'INACTIVE', 'UPCOMING', 'EXPIRED', 'EXHAUSTED']).optional(),
  ),
  discountType: z.preprocess(
    emptyToUndefined,
    z.enum(['PERCENT', 'FIXED_AMOUNT']).optional(),
  ),
  isCombo: optionalBoolean,
  branchId: optionalUuid('Mã chi nhánh không hợp lệ'),
  courseId: optionalUuid('Mã khóa học không hợp lệ'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  sortBy: z
    .enum(['createdAt', 'startsAt', 'endsAt', 'code', 'discountValue', 'usageLimit', 'usedCount'])
    .default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

export const applyVoucherSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1, 'Vui lòng nhập mã ưu đãi')
    .max(32, 'Mã ưu đãi tối đa 32 ký tự')
    .transform((value) => value.toUpperCase()),
  subtotal: moneySchema.positive('Giá trị đơn hàng phải lớn hơn 0'),
  branchId: z.uuid('Mã chi nhánh không hợp lệ').nullable().optional(),
  courseId: z.uuid('Mã khóa học không hợp lệ').nullable().optional(),
});

export type CreateVoucherInput = z.infer<typeof createVoucherSchema>;
export type UpdateVoucherInput = z.infer<typeof updateVoucherSchema>;
export type VoucherListQuery = z.infer<typeof voucherListQuerySchema>;
export type ApplyVoucherInput = z.infer<typeof applyVoucherSchema>;
