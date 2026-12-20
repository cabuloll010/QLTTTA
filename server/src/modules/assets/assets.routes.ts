import { Router } from 'express';
import { prisma } from '../../config/prisma';
import { authenticate } from '../../middlewares/auth';
import { asyncHandler } from '../../middlewares/errorHandler';
import { requirePermission } from '../../middlewares/rbac';
import { scopeGuard } from '../../middlewares/scopeGuard';
import { validateBody } from '../../middlewares/validate';
import { validateQuery } from '../../middlewares/validateQuery';
import {
  assetDueSummaryController,
  createAssetController,
  createAssetLogController,
  getAssetController,
  listAssetLogsController,
  listAssetsController,
  resolveAssetLogController,
  updateAssetController,
} from './assets.controller';
import {
  assetListQuerySchema,
  createAssetLogSchema,
  createAssetSchema,
  resolveAssetLogSchema,
  updateAssetSchema,
} from './assets.schema';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function assetScope(req: { params: { id?: string | string[] } }) {
  const id = String(req.params.id ?? '');
  if (!UUID_RE.test(id)) return null;
  const asset = await prisma.asset.findUnique({ where: { id }, select: { room: { select: { branchId: true } } } });
  return asset ? { branchId: asset.room.branchId } : null;
}

export const assetsRouter = Router();
assetsRouter.use(authenticate);

/**
 * @openapi
 * /api/assets:
 *   get:
 *     summary: Danh sách tài sản theo phạm vi chi nhánh, phòng và trạng thái
 *     description: >
 *       Bộ lọc due=overdue/due7/due30 dựa trên nextMaintainAt. Quản lý chi nhánh chỉ thấy
 *       tài sản trong chi nhánh được gán; người có system.manage xem được toàn chuỗi.
 *     tags: [Tài sản & Thiết bị]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: branchId
 *         schema: { type: string, format: uuid }
 *       - in: query
 *         name: roomId
 *         schema: { type: string, format: uuid }
 *       - in: query
 *         name: status
 *         schema: { type: string, enum: [GOOD, NEED_REPAIR, BROKEN, RETIRED] }
 *       - in: query
 *         name: due
 *         schema: { type: string, enum: [overdue, due7, due30] }
 *       - in: query
 *         name: q
 *         schema: { type: string }
 *         description: Tìm theo tên, mã hoặc số serial
 *     responses:
 *       200: { description: Danh sách tài sản và trạng thái hạn bảo trì }
 *       400: { description: VALIDATION_ERROR }
 *       401: { description: UNAUTHORIZED }
 *       403: { description: FORBIDDEN }
 */
assetsRouter.get(
  '/',
  requirePermission('asset.view'),
  validateQuery(assetListQuerySchema),
  asyncHandler(listAssetsController),
);

/**
 * @openapi
 * /api/assets/maintenance-summary:
 *   get:
 *     summary: Tóm tắt tài sản quá hạn, sắp đến hạn và cần sửa chữa
 *     tags: [Tài sản & Thiết bị]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200: { description: Số lượng cảnh báo theo phạm vi người dùng }
 *       401: { description: UNAUTHORIZED }
 *       403: { description: FORBIDDEN }
 */
assetsRouter.get('/maintenance-summary', requirePermission('asset.view'), asyncHandler(assetDueSummaryController));

/**
 * @openapi
 * /api/assets:
 *   post:
 *     summary: Tạo tài sản hoặc thiết bị tại phòng thuộc chi nhánh trong phạm vi
 *     tags: [Tài sản & Thiết bị]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [roomId, code, name, category]
 *             properties:
 *               roomId: { type: string, format: uuid }
 *               code: { type: string, example: 'TB-MC-001' }
 *               name: { type: string, example: 'Máy chiếu Epson' }
 *               category: { type: string, example: 'Máy chiếu' }
 *               serialNumber: { type: string, nullable: true }
 *               purchaseDate: { type: string, format: date }
 *               purchasePrice: { type: number, minimum: 0 }
 *               nextMaintainAt: { type: string, format: date }
 *               status: { type: string, enum: [GOOD, NEED_REPAIR, BROKEN, RETIRED] }
 *               note: { type: string }
 *     responses:
 *       201: { description: Đã tạo tài sản }
 *       400: { description: VALIDATION_ERROR }
 *       403: { description: FORBIDDEN hoặc tài sản ngoài scope }
 *       404: { description: NOT_FOUND phòng học }
 *       409: { description: ASSET_CODE_EXISTS }
 */
assetsRouter.post('/', requirePermission('asset.manage'), validateBody(createAssetSchema), asyncHandler(createAssetController));

/**
 * @openapi
 * /api/assets/{id}:
 *   get:
 *     summary: Chi tiết tài sản trong phạm vi chi nhánh
 *     tags: [Tài sản & Thiết bị]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Tài sản kèm phòng và chi nhánh }
 *       403: { description: FORBIDDEN }
 *       404: { description: NOT_FOUND }
 *   put:
 *     summary: Cập nhật tài sản hoặc chuyển phòng
 *     description: >
 *       Khi đổi roomId, máy chủ kiểm tra quyền trên cả chi nhánh của phòng cũ và phòng mới
 *       trước khi cập nhật, chống IDOR và chuyển tài sản vượt phạm vi.
 *     tags: [Tài sản & Thiết bị]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               roomId: { type: string, format: uuid }
 *               name: { type: string }
 *               category: { type: string }
 *               serialNumber: { type: string, nullable: true }
 *               purchaseDate: { type: string, format: date, nullable: true }
 *               purchasePrice: { type: number, nullable: true }
 *               nextMaintainAt: { type: string, format: date, nullable: true }
 *               status: { type: string, enum: [GOOD, NEED_REPAIR, BROKEN, RETIRED] }
 *               note: { type: string, nullable: true }
 *     responses:
 *       200: { description: Đã cập nhật tài sản }
 *       400: { description: VALIDATION_ERROR }
 *       403: { description: FORBIDDEN (ngoài phạm vi phòng cũ hoặc mới) }
 *       404: { description: NOT_FOUND }
 */
assetsRouter.get(
  '/:id',
  requirePermission('asset.view'),
  scopeGuard(assetScope, { entity: 'Asset', mode: 'BRANCH' }),
  asyncHandler(getAssetController),
);
assetsRouter.put(
  '/:id',
  requirePermission('asset.manage'),
  validateBody(updateAssetSchema),
  scopeGuard(assetScope, { entity: 'Asset', mode: 'BRANCH' }),
  asyncHandler(updateAssetController),
);

/**
 * @openapi
 * /api/assets/{id}/logs:
 *   get:
 *     summary: Nhật ký sự cố và sửa chữa của tài sản
 *     tags: [Tài sản & Thiết bị]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Nhật ký theo thời gian giảm dần }
 *       403: { description: FORBIDDEN }
 *       404: { description: NOT_FOUND }
 *   post:
 *     summary: Báo hỏng hoặc báo thiết bị cần sửa
 *     tags: [Tài sản & Thiết bị]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [issue]
 *             properties:
 *               issue: { type: string, example: 'Máy chiếu không nhận tín hiệu HDMI' }
 *               markAs: { type: string, enum: [NEED_REPAIR, BROKEN], default: NEED_REPAIR }
 *     responses:
 *       201: { description: Đã tạo nhật ký báo hỏng và cập nhật trạng thái tài sản }
 *       400: { description: VALIDATION_ERROR }
 *       403: { description: FORBIDDEN }
 *       404: { description: NOT_FOUND }
 */
assetsRouter.get('/:id/logs', requirePermission('asset.view'), scopeGuard(assetScope, { entity: 'Asset', mode: 'BRANCH' }), asyncHandler(listAssetLogsController));
assetsRouter.post('/:id/logs', requirePermission('asset.manage'), validateBody(createAssetLogSchema), scopeGuard(assetScope, { entity: 'Asset', mode: 'BRANCH' }), asyncHandler(createAssetLogController));

/**
 * @openapi
 * /api/assets/{id}/logs/{logId}/resolve:
 *   put:
 *     summary: Ghi nhận sửa chữa hoàn tất, chi phí và hạn bảo trì tiếp theo
 *     tags: [Tài sản & Thiết bị]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *       - in: path
 *         name: logId
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [resolution]
 *             properties:
 *               resolution: { type: string, example: 'Thay cáp HDMI và kiểm tra lại cổng tín hiệu' }
 *               cost: { type: number, minimum: 0, default: 0 }
 *               nextMaintainAt: { type: string, format: date }
 *     responses:
 *       200: { description: Đã ghi nhận sửa chữa và đưa tài sản về GOOD }
 *       400: { description: VALIDATION_ERROR }
 *       403: { description: FORBIDDEN }
 *       404: { description: NOT_FOUND }
 *       409: { description: LOG_ALREADY_RESOLVED }
 */
assetsRouter.put(
  '/:id/logs/:logId/resolve',
  requirePermission('asset.manage'),
  validateBody(resolveAssetLogSchema),
  scopeGuard(assetScope, { entity: 'Asset', mode: 'BRANCH' }),
  asyncHandler(resolveAssetLogController),
);
