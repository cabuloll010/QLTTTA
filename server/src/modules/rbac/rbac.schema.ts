import { z } from 'zod';

const permissionCodes = z
  .array(
    z
      .string({ message: 'Mã quyền phải là chuỗi' })
      .trim()
      .min(3, 'Mã quyền không hợp lệ')
      .max(60, 'Mã quyền không hợp lệ'),
  )
  .max(200, 'Quá nhiều quyền trong một vai trò')
  .transform((codes) => [...new Set(codes)]);

export const createRoleSchema = z.object({
  code: z
    .string({ message: 'Mã vai trò là bắt buộc' })
    .trim()
    .regex(/^[A-Z][A-Z0-9_]{2,39}$/, 'Mã vai trò dạng IN_HOA, số và gạch dưới, từ 3 đến 40 ký tự'),
  name: z
    .string({ message: 'Tên vai trò là bắt buộc' })
    .trim()
    .min(1, 'Tên vai trò là bắt buộc')
    .max(80, 'Tên vai trò tối đa 80 ký tự'),
  description: z.string().trim().max(255, 'Mô tả tối đa 255 ký tự').optional(),
  permissions: permissionCodes,
});

export const updateRoleSchema = z
  .object({
    name: z.string().trim().min(1, 'Tên vai trò là bắt buộc').max(80, 'Tên vai trò tối đa 80 ký tự').optional(),
    description: z.string().trim().max(255, 'Mô tả tối đa 255 ký tự').nullable().optional(),
    permissions: permissionCodes.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'Không có dữ liệu cần cập nhật' });

export const setUserRolesSchema = z.object({
  roleIds: z
    .array(z.uuid({ message: 'Mã vai trò không hợp lệ' }))
    .max(20, 'Tối đa 20 vai trò cho một người dùng')
    .transform((ids) => [...new Set(ids)]),
});

export type CreateRoleInput = z.infer<typeof createRoleSchema>;
export type UpdateRoleInput = z.infer<typeof updateRoleSchema>;
export type SetUserRolesInput = z.infer<typeof setUserRolesSchema>;
