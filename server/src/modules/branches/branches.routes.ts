import { Router } from 'express';
import { prisma } from '../../config/prisma';
import { authenticate } from '../../middlewares/auth';
import { asyncHandler } from '../../middlewares/errorHandler';
import { requirePermission } from '../../middlewares/rbac';
import { scopeGuard } from '../../middlewares/scopeGuard';
import { validateBody } from '../../middlewares/validate';
import { validateQuery } from '../../middlewares/validateQuery';
import {
  createBranchController,
  createRoomController,
  createRoomMaintenanceController,
  getBranchController,
  listBranchesController,
  listRoomMaintenancesController,
  listRoomsController,
  updateBranchController,
  updateRoomController,
  updateRoomMaintenanceController,
} from './branches.controller';
import {
  branchListQuerySchema,
  createBranchSchema,
  createRoomMaintenanceSchema,
  createRoomSchema,
  maintenanceStatusQuerySchema,
  roomStatusQuerySchema,
  updateBranchSchema,
  updateRoomMaintenanceSchema,
  updateRoomSchema,
} from './branches.schema';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function branchScope(req: { params: { id?: string | string[] } }) {
  const id = String(req.params.id ?? '');
  if (!UUID_RE.test(id)) return null;
  const branch = await prisma.branch.findUnique({ where: { id }, select: { id: true } });
  return branch ? { branchId: branch.id } : null;
}

async function roomScope(req: { params: { roomId?: string | string[] } }) {
  const id = String(req.params.roomId ?? '');
  if (!UUID_RE.test(id)) return null;
  const room = await prisma.room.findUnique({ where: { id }, select: { branchId: true } });
  return room ? { branchId: room.branchId } : null;
}

async function maintenanceScope(req: { params: { maintenanceId?: string | string[] } }) {
  const id = String(req.params.maintenanceId ?? '');
  if (!UUID_RE.test(id)) return null;
  const row = await prisma.roomMaintenance.findUnique({ where: { id }, select: { room: { select: { branchId: true } } } });
  return row ? { branchId: row.room.branchId } : null;
}

export const branchesRouter = Router();
branchesRouter.use(authenticate);

/**
 * @openapi
 * /api/branches:
 *   get:
 *     summary: Danh sách chi nhánh trong phạm vi người dùng
 *     description: >
 *       Người có system.manage thấy toàn bộ chi nhánh; các vai trò khác chỉ thấy chi nhánh
 *       được gán (branchId trên tài khoản). Lọc theo từ khóa và trạng thái hoạt động.
 *     tags: [Chi nhánh & Phòng học]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: q
 *         schema: { type: string }
 *         description: Tìm theo tên, mã hoặc địa chỉ
 *       - in: query
 *         name: status
 *         schema: { type: string, enum: [active, inactive] }
 *     responses:
 *       200: { description: Danh sách chi nhánh kèm số phòng }
 *       400: { description: VALIDATION_ERROR }
 *       401: { description: UNAUTHORIZED }
 *       403: { description: FORBIDDEN }
 *   post:
 *     summary: Tạo chi nhánh mới (chỉ system.manage)
 *     tags: [Chi nhánh & Phòng học]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [code, name, address, phone]
 *             properties:
 *               code: { type: string, example: 'CS4-Q7' }
 *               name: { type: string, example: 'Cơ sở 4 – Quận 7' }
 *               address: { type: string, example: '15 Nguyễn Văn Linh, Quận 7' }
 *               phone: { type: string, example: '02837220004' }
 *               email: { type: string, format: email, nullable: true }
 *     responses:
 *       201: { description: Đã tạo chi nhánh }
 *       400: { description: VALIDATION_ERROR }
 *       403: { description: FORBIDDEN }
 *       409: { description: BRANCH_CODE_EXISTS }
 */
branchesRouter.get(
  '/',
  requirePermission('branch.view'),
  validateQuery(branchListQuerySchema),
  asyncHandler(listBranchesController),
);
branchesRouter.post(
  '/',
  requirePermission('branch.manage'),
  validateBody(createBranchSchema),
  asyncHandler(createBranchController),
);

/**
 * @openapi
 * /api/branches/{id}:
 *   get:
 *     summary: Chi tiết một chi nhánh
 *     tags: [Chi nhánh & Phòng học]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Chi tiết chi nhánh }
 *       403: { description: FORBIDDEN (ngoài phạm vi chi nhánh) }
 *       404: { description: NOT_FOUND }
 *   put:
 *     summary: Cập nhật chi nhánh (tên, địa chỉ, liên hệ, trạng thái hoạt động)
 *     tags: [Chi nhánh & Phòng học]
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
 *               name: { type: string }
 *               address: { type: string }
 *               phone: { type: string }
 *               email: { type: string, nullable: true }
 *               isActive: { type: boolean }
 *     responses:
 *       200: { description: Đã cập nhật chi nhánh }
 *       400: { description: VALIDATION_ERROR }
 *       403: { description: FORBIDDEN }
 *       404: { description: NOT_FOUND }
 */
branchesRouter.get(
  '/:id',
  requirePermission('branch.view'),
  scopeGuard(branchScope, { entity: 'Branch', mode: 'BRANCH' }),
  asyncHandler(getBranchController),
);
branchesRouter.put(
  '/:id',
  requirePermission('branch.manage'),
  validateBody(updateBranchSchema),
  scopeGuard(branchScope, { entity: 'Branch', mode: 'BRANCH' }),
  asyncHandler(updateBranchController),
);

/**
 * @openapi
 * /api/branches/{id}/rooms:
 *   get:
 *     summary: Sơ đồ phòng học của chi nhánh (sắp theo tầng, mã phòng)
 *     tags: [Chi nhánh & Phòng học]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *       - in: query
 *         name: status
 *         schema: { type: string, enum: [ACTIVE, MAINTENANCE, INACTIVE] }
 *     responses:
 *       200: { description: Danh sách phòng của chi nhánh }
 *       403: { description: FORBIDDEN }
 *       404: { description: NOT_FOUND }
 *   post:
 *     summary: Thêm phòng học vào chi nhánh
 *     description: Sức chứa là giới hạn vật lý độc lập, không tự nâng theo sĩ số lớp.
 *     tags: [Chi nhánh & Phòng học]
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
 *             required: [code, name, floor, capacity]
 *             properties:
 *               code: { type: string, example: 'P09' }
 *               name: { type: string, example: 'Phòng 09' }
 *               floor: { type: integer, example: 3 }
 *               capacity: { type: integer, minimum: 1, maximum: 200, example: 24 }
 *               note: { type: string, nullable: true }
 *     responses:
 *       201: { description: Đã thêm phòng }
 *       400: { description: VALIDATION_ERROR }
 *       403: { description: FORBIDDEN }
 *       409: { description: ROOM_CODE_EXISTS hoặc BRANCH_INACTIVE }
 */
branchesRouter.get(
  '/:id/rooms',
  requirePermission('room.view'),
  validateQuery(roomStatusQuerySchema),
  scopeGuard(branchScope, { entity: 'Branch', mode: 'BRANCH' }),
  asyncHandler(listRoomsController),
);
branchesRouter.post(
  '/:id/rooms',
  requirePermission('room.manage'),
  validateBody(createRoomSchema),
  scopeGuard(branchScope, { entity: 'Branch', mode: 'BRANCH' }),
  asyncHandler(createRoomController),
);

/**
 * @openapi
 * /api/branches/{id}/rooms/{roomId}:
 *   put:
 *     summary: Cập nhật phòng học (tên, tầng, sức chứa, trạng thái, ghi chú)
 *     description: Không cho đổi mã phòng; capacity giữ nguyên bán chất giới hạn vật lý.
 *     tags: [Chi nhánh & Phòng học]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *       - in: path
 *         name: roomId
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name: { type: string }
 *               floor: { type: integer }
 *               capacity: { type: integer }
 *               note: { type: string, nullable: true }
 *               status: { type: string, enum: [ACTIVE, MAINTENANCE, INACTIVE] }
 *     responses:
 *       200: { description: Đã cập nhật phòng }
 *       400: { description: VALIDATION_ERROR }
 *       403: { description: FORBIDDEN }
 *       404: { description: NOT_FOUND }
 */
branchesRouter.put(
  '/:id/rooms/:roomId',
  requirePermission('room.manage'),
  validateBody(updateRoomSchema),
  scopeGuard(roomScope, { entity: 'Room', mode: 'BRANCH' }),
  asyncHandler(updateRoomController),
);

/**
 * @openapi
 * /api/branches/{id}/rooms/{roomId}/maintenances:
 *   get:
 *     summary: Lịch bảo trì của phòng học
 *     tags: [Chi nhánh & Phòng học]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *       - in: path
 *         name: roomId
 *         required: true
 *         schema: { type: string, format: uuid }
 *       - in: query
 *         name: status
 *         schema: { type: string, enum: [PLANNED, ONGOING, DONE, CANCELLED] }
 *     responses:
 *       200: { description: Danh sách lịch bảo trì }
 *       403: { description: FORBIDDEN }
 *       404: { description: NOT_FOUND }
 *   post:
 *     summary: Lên lịch bảo trì phòng theo khoảng thời gian
 *     description: Chặn lịch trùng khoảng thời gian với lịch PLANNED/ONGOING khác của cùng phòng.
 *     tags: [Chi nhánh & Phòng học]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *       - in: path
 *         name: roomId
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [startsAt, endsAt, reason]
 *             properties:
 *               startsAt: { type: string, format: date-time }
 *               endsAt: { type: string, format: date-time }
 *               reason: { type: string, example: 'Bảo trì máy chiếu và hệ thống âm thanh' }
 *     responses:
 *       201: { description: Đã tạo lịch bảo trì }
 *       400: { description: VALIDATION_ERROR }
 *       403: { description: FORBIDDEN }
 *       404: { description: NOT_FOUND }
 *       409: { description: ROOM_MAINTENANCE_OVERLAP }
 */
branchesRouter.get(
  '/:id/rooms/:roomId/maintenances',
  requirePermission('room.view'),
  validateQuery(maintenanceStatusQuerySchema),
  scopeGuard(roomScope, { entity: 'Room', mode: 'BRANCH' }),
  asyncHandler(listRoomMaintenancesController),
);
branchesRouter.post(
  '/:id/rooms/:roomId/maintenances',
  requirePermission('room.manage'),
  validateBody(createRoomMaintenanceSchema),
  scopeGuard(roomScope, { entity: 'Room', mode: 'BRANCH' }),
  asyncHandler(createRoomMaintenanceController),
);

/**
 * @openapi
 * /api/branches/{id}/rooms/{roomId}/maintenances/{maintenanceId}:
 *   put:
 *     summary: Cập nhật lịch bảo trì (thời gian, lý do, trạng thái PLANNED/ONGOING/DONE/CANCELLED)
 *     tags: [Chi nhánh & Phòng học]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *       - in: path
 *         name: roomId
 *         required: true
 *         schema: { type: string, format: uuid }
 *       - in: path
 *         name: maintenanceId
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               startsAt: { type: string, format: date-time }
 *               endsAt: { type: string, format: date-time }
 *               reason: { type: string }
 *               status: { type: string, enum: [PLANNED, ONGOING, DONE, CANCELLED] }
 *     responses:
 *       200: { description: Đã cập nhật lịch bảo trì }
 *       400: { description: VALIDATION_ERROR }
 *       403: { description: FORBIDDEN }
 *       404: { description: NOT_FOUND }
 *       409: { description: ROOM_MAINTENANCE_OVERLAP }
 */
branchesRouter.put(
  '/:id/rooms/:roomId/maintenances/:maintenanceId',
  requirePermission('room.manage'),
  validateBody(updateRoomMaintenanceSchema),
  scopeGuard(maintenanceScope, { entity: 'RoomMaintenance', mode: 'BRANCH' }),
  asyncHandler(updateRoomMaintenanceController),
);
