import { z } from 'zod';

export const ASSET_STATUSES = ['GOOD', 'NEED_REPAIR', 'BROKEN', 'RETIRED'] as const;

const dueFilterValues = ['overdue', 'due7', 'due30'] as const;

const emptyToUndefined = (value: unknown) => (value === '' ? undefined : value);

export const assetListQuerySchema = z.object({
  branchId: z.preprocess(emptyToUndefined, z.uuid({ message: 'Mã chi nhánh không hợp lệ' }).optional()),
  roomId: z.preprocess(emptyToUndefined, z.uuid({ message: 'Mã phòng không hợp lệ' }).optional()),
  status: z.preprocess(emptyToUndefined, z.enum(ASSET_STATUSES).optional()),
  due: z.preprocess(emptyToUndefined, z.enum(dueFilterValues).optional()),
  q: z.preprocess(emptyToUndefined, z.string().trim().max(100).optional()),
});

const assetCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9-]{2,30}$/, 'Mã tài sản chỉ gồm chữ không dấu, số và dấu gạch ngang');

const money = z.number().min(0, 'Giá mua không được âm').max(10_000_000_000, 'Giá mua quá lớn');

export const createAssetSchema = z.object({
  roomId: z.uuid({ message: 'Mã phòng không hợp lệ' }),
  code: assetCode,
  name: z.string().trim().min(2, 'Tên tài sản quá ngắn').max(120, 'Tên tài sản quá dài'),
  category: z.string().trim().min(2, 'Nhóm tài sản quá ngắn').max(60, 'Nhóm tài sản quá dài'),
  serialNumber: z.string().trim().max(60, 'Số serial quá dài').optional(),
  purchaseDate: z.iso.date({ message: 'Ngày mua không hợp lệ (yyyy-mm-dd)' }).optional(),
  purchasePrice: money.optional(),
  nextMaintainAt: z.iso.date({ message: 'Ngày bảo trì tiếp theo không hợp lệ (yyyy-mm-dd)' }).optional(),
  status: z.enum(ASSET_STATUSES, { message: 'Trạng thái tài sản không hợp lệ' }).optional(),
  note: z.string().trim().max(500, 'Ghi chú quá dài').optional(),
});

export const updateAssetSchema = z
  .object({
    roomId: z.uuid({ message: 'Mã phòng không hợp lệ' }).optional(),
    name: z.string().trim().min(2, 'Tên tài sản quá ngắn').max(120, 'Tên tài sản quá dài').optional(),
    category: z.string().trim().min(2, 'Nhóm tài sản quá ngắn').max(60, 'Nhóm tài sản quá dài').optional(),
    serialNumber: z.string().trim().max(60, 'Số serial quá dài').nullable().optional(),
    purchaseDate: z.iso.date({ message: 'Ngày mua không hợp lệ (yyyy-mm-dd)' }).nullable().optional(),
    purchasePrice: money.nullable().optional(),
    nextMaintainAt: z.iso.date({ message: 'Ngày bảo trì tiếp theo không hợp lệ (yyyy-mm-dd)' }).nullable().optional(),
    status: z.enum(ASSET_STATUSES, { message: 'Trạng thái tài sản không hợp lệ' }).optional(),
    note: z.string().trim().max(500, 'Ghi chú quá dài').nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'Cần ít nhất một trường để cập nhật' });

export const createAssetLogSchema = z.object({
  issue: z.string().trim().min(3, 'Mô tả sự cố quá ngắn').max(500, 'Mô tả sự cố quá dài'),
  markAs: z.enum(['NEED_REPAIR', 'BROKEN']).default('NEED_REPAIR'),
});

export const resolveAssetLogSchema = z.object({
  resolution: z.string().trim().min(3, 'Nội dung xử lý quá ngắn').max(500, 'Nội dung xử lý quá dài'),
  cost: money.default(0),
  nextMaintainAt: z.iso.date({ message: 'Ngày bảo trì tiếp theo không hợp lệ (yyyy-mm-dd)' }).optional(),
});

export type AssetListQuery = z.infer<typeof assetListQuerySchema>;
export type CreateAssetInput = z.infer<typeof createAssetSchema>;
export type UpdateAssetInput = z.infer<typeof updateAssetSchema>;
export type CreateAssetLogInput = z.infer<typeof createAssetLogSchema>;
export type ResolveAssetLogInput = z.infer<typeof resolveAssetLogSchema>;
