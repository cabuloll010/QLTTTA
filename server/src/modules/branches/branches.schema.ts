import { z } from 'zod';

const ROOM_STATUSES = ['ACTIVE', 'MAINTENANCE', 'INACTIVE'] as const;
const MAINTENANCE_STATUSES = ['PLANNED', 'ONGOING', 'DONE', 'CANCELLED'] as const;

/** Chuỗi rỗng từ query string (vd: ?status=) được coi như không lọc. */
const emptyToUndefined = (value: unknown) => (value === '' ? undefined : value);

const codeSchema = (min: number, max: number) =>
  z
    .string()
    .trim()
    .toUpperCase()
    .regex(new RegExp(`^[A-Z0-9-]{${min},${max}}$`), 'Mã chỉ gồm chữ không dấu, số và dấu gạch ngang');

const branchNameSchema = z.string().trim().min(2, 'Tên chi nhánh quá ngắn').max(120, 'Tên chi nhánh quá dài');
const addressSchema = z.string().trim().min(5, 'Địa chỉ quá ngắn').max(255, 'Địa chỉ quá dài');
const phoneSchema = z.string().trim().regex(/^(0|\+84)\d{9,10}$/, 'Số điện thoại Việt Nam không hợp lệ');
const emailSchema = z.email({ message: 'Email không hợp lệ' }).max(120, 'Email quá dài');
const isoDateSchema = z.iso.datetime({ offset: true, message: 'Thời điểm không hợp lệ (cần định dạng ISO 8601)' });

export const branchListQuerySchema = z.object({
  q: z.preprocess(emptyToUndefined, z.string().trim().max(100).optional()),
  status: z.preprocess(emptyToUndefined, z.enum(['active', 'inactive']).optional()),
});

export const roomStatusQuerySchema = z.object({
  status: z.preprocess(emptyToUndefined, z.enum(ROOM_STATUSES).optional()),
});

export const maintenanceStatusQuerySchema = z.object({
  status: z.preprocess(emptyToUndefined, z.enum(MAINTENANCE_STATUSES).optional()),
});

export const createBranchSchema = z.object({
  code: codeSchema(2, 20),
  name: branchNameSchema,
  address: addressSchema,
  phone: phoneSchema,
  email: emailSchema.optional(),
});

export const updateBranchSchema = z
  .object({
    name: branchNameSchema.optional(),
    address: addressSchema.optional(),
    phone: phoneSchema.optional(),
    email: emailSchema.nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'Cần ít nhất một trường để cập nhật' });

export const createRoomSchema = z.object({
  code: codeSchema(1, 20),
  name: z.string().trim().min(1, 'Tên phòng không được để trống').max(100, 'Tên phòng quá dài'),
  floor: z.number().int('Tầng phải là số nguyên').min(-2, 'Tầng thấp nhất là -2').max(50, 'Tầng cao nhất là 50'),
  capacity: z.number().int('Sức chứa phải là số nguyên').min(1, 'Sức chứa tối thiểu là 1').max(200, 'Sức chứa tối đa là 200'),
  note: z.string().trim().max(500, 'Ghi chú quá dài').optional(),
});

export const updateRoomSchema = z
  .object({
    name: z.string().trim().min(1, 'Tên phòng không được để trống').max(100, 'Tên phòng quá dài').optional(),
    floor: z.number().int('Tầng phải là số nguyên').min(-2).max(50).optional(),
    capacity: z.number().int('Sức chứa phải là số nguyên').min(1, 'Sức chứa tối thiểu là 1').max(200, 'Sức chứa tối đa là 200').optional(),
    note: z.string().trim().max(500, 'Ghi chú quá dài').nullable().optional(),
    status: z.enum(ROOM_STATUSES, { message: 'Trạng thái phòng không hợp lệ' }).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'Cần ít nhất một trường để cập nhật' });

export const createRoomMaintenanceSchema = z
  .object({
    startsAt: isoDateSchema,
    endsAt: isoDateSchema,
    reason: z.string().trim().min(3, 'Lý do bảo trì quá ngắn').max(255, 'Lý do bảo trì quá dài'),
  })
  .refine((value) => new Date(value.endsAt) > new Date(value.startsAt), {
    path: ['endsAt'],
    message: 'Thời điểm kết thúc phải sau thời điểm bắt đầu',
  });

export const updateRoomMaintenanceSchema = z
  .object({
    startsAt: isoDateSchema.optional(),
    endsAt: isoDateSchema.optional(),
    reason: z.string().trim().min(3, 'Lý do bảo trì quá ngắn').max(255, 'Lý do bảo trì quá dài').optional(),
    status: z.enum(MAINTENANCE_STATUSES, { message: 'Trạng thái bảo trì không hợp lệ' }).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'Cần ít nhất một trường để cập nhật' });

export type BranchListQuery = z.infer<typeof branchListQuerySchema>;
export type RoomStatusQuery = z.infer<typeof roomStatusQuerySchema>;
export type MaintenanceStatusQuery = z.infer<typeof maintenanceStatusQuerySchema>;
export type CreateBranchInput = z.infer<typeof createBranchSchema>;
export type UpdateBranchInput = z.infer<typeof updateBranchSchema>;
export type CreateRoomInput = z.infer<typeof createRoomSchema>;
export type UpdateRoomInput = z.infer<typeof updateRoomSchema>;
export type CreateRoomMaintenanceInput = z.infer<typeof createRoomMaintenanceSchema>;
export type UpdateRoomMaintenanceInput = z.infer<typeof updateRoomMaintenanceSchema>;
