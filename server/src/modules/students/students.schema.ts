import { z } from 'zod';

const emptyToUndefined = (value: unknown) => (value === '' ? undefined : value);
const ymdSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày phải theo định dạng YYYY-MM-DD');
const vnPhoneSchema = z
  .string()
  .trim()
  .regex(/^(0|\+84)\d{9,10}$/, 'Số điện thoại Việt Nam không hợp lệ');
const emailSchema = z.email({ message: 'Email không hợp lệ' }).max(120, 'Email quá dài');

const profileFields = {
  fullName: z.string().trim().min(2, 'Họ tên học viên quá ngắn').max(120, 'Họ tên học viên quá dài'),
  email: z.preprocess(emptyToUndefined, emailSchema.optional()),
  phone: z.preprocess(emptyToUndefined, vnPhoneSchema.optional()),
  dateOfBirth: z.preprocess(emptyToUndefined, ymdSchema.nullable().optional()),
  gender: z.preprocess(emptyToUndefined, z.string().trim().max(20, 'Giới tính quá dài').nullable().optional()),
  address: z.preprocess(emptyToUndefined, z.string().trim().max(255, 'Địa chỉ quá dài').nullable().optional()),
  currentLevel: z.preprocess(emptyToUndefined, z.string().trim().max(60, 'Trình độ quá dài').nullable().optional()),
  parentName: z.preprocess(emptyToUndefined, z.string().trim().max(120, 'Tên phụ huynh quá dài').nullable().optional()),
  parentPhone: z.preprocess(emptyToUndefined, vnPhoneSchema.nullable().optional()),
  parentEmail: z.preprocess(emptyToUndefined, emailSchema.nullable().optional()),
  emergencyContact: z.preprocess(emptyToUndefined, z.string().trim().max(255, 'Liên hệ khẩn cấp quá dài').nullable().optional()),
};

const checkedRequiredContact = {
  message: 'Cần nhập ít nhất email hoặc số điện thoại học viên',
  path: ['phone'],
};

export const createStudentSchema = z
  .object({
    ...profileFields,
    branchId: z.uuid('Mã chi nhánh không hợp lệ').nullable().optional(),
    status: z.enum(['ACTIVE', 'RESERVED', 'GRADUATED', 'DROPPED']).optional(),
  })
  .refine((value) => Boolean(value.email || value.phone), checkedRequiredContact);

export const updateStudentSchema = z
  .object({
    fullName: profileFields.fullName.optional(),
    email: z.preprocess(emptyToUndefined, emailSchema.optional()),
    phone: z.preprocess(emptyToUndefined, vnPhoneSchema.optional()),
    dateOfBirth: profileFields.dateOfBirth,
    gender: profileFields.gender,
    address: profileFields.address,
    currentLevel: profileFields.currentLevel,
    parentName: profileFields.parentName,
    parentPhone: profileFields.parentPhone,
    parentEmail: profileFields.parentEmail,
    emergencyContact: profileFields.emergencyContact,
    status: z.enum(['ACTIVE', 'RESERVED', 'GRADUATED', 'DROPPED']).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'Cần ít nhất một trường để cập nhật' });

export const studentListQuerySchema = z.object({
  q: z.preprocess(emptyToUndefined, z.string().trim().max(100).optional()),
  status: z.preprocess(emptyToUndefined, z.enum(['ACTIVE', 'RESERVED', 'GRADUATED', 'DROPPED']).optional()),
  branchId: z.preprocess(emptyToUndefined, z.uuid('Mã chi nhánh không hợp lệ').optional()),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  sortBy: z.enum(['joinedAt', 'studentCode', 'fullName', 'status']).default('joinedAt'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

export type CreateStudentInput = z.infer<typeof createStudentSchema>;
export type UpdateStudentInput = z.infer<typeof updateStudentSchema>;
export type StudentListQuery = z.infer<typeof studentListQuerySchema>;
