import { Router } from 'express';
import { authenticate } from '../../middlewares/auth';
import { asyncHandler } from '../../middlewares/errorHandler';
import { requirePermission } from '../../middlewares/rbac';
import { validateBody } from '../../middlewares/validate';
import {
  createRoleController,
  deleteRoleController,
  getRoleController,
  listPermissionsController,
  listRolesController,
  setUserRolesController,
  updateRoleController,
} from './rbac.controller';
import { createRoleSchema, setUserRolesSchema, updateRoleSchema } from './rbac.schema';

export const rbacRouter = Router();

rbacRouter.use(authenticate);

/**
 * @openapi
 * /api/rbac/permissions:
 *   get:
 *     summary: Danh sách toàn bộ quyền động theo module
 *     tags: [RBAC]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200: { description: Danh sách quyền }
 *       401: { description: UNAUTHORIZED }
 *       403: { description: FORBIDDEN }
 */
rbacRouter.get(
  '/permissions',
  requirePermission('rbac.view'),
  asyncHandler(listPermissionsController),
);

/**
 * @openapi
 * /api/rbac/roles:
 *   get:
 *     summary: Danh sách vai trò kèm ma trận quyền
 *     tags: [RBAC]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200: { description: Danh sách vai trò }
 *       401: { description: UNAUTHORIZED }
 *       403: { description: FORBIDDEN }
 *   post:
 *     summary: Tạo vai trò tùy chỉnh
 *     description: >
 *       Không thể cấp quyền mà người thực hiện không có. Chỉ SUPER_ADMIN được tạo vai trò chứa
 *       system.manage hoặc rbac.manage.
 *     tags: [RBAC]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [code, name, permissions]
 *             properties:
 *               code: { type: string, example: 'SALE_LEAD' }
 *               name: { type: string, example: 'Trưởng nhóm tuyển sinh' }
 *               description: { type: string }
 *               permissions:
 *                 type: array
 *                 items: { type: string }
 *                 example: ['crm.view', 'crm.update']
 *     responses:
 *       201: { description: Đã tạo vai trò }
 *       400: { description: VALIDATION_ERROR hoặc UNKNOWN_PERMISSION }
 *       403: { description: PRIVILEGE_ESCALATION_BLOCKED }
 *       409: { description: ROLE_CODE_EXISTS }
 */
rbacRouter.get('/roles', requirePermission('rbac.view'), asyncHandler(listRolesController));
rbacRouter.post(
  '/roles',
  requirePermission('rbac.manage'),
  validateBody(createRoleSchema),
  asyncHandler(createRoleController),
);

/**
 * @openapi
 * /api/rbac/roles/{id}:
 *   get:
 *     summary: Chi tiết vai trò và ma trận quyền
 *     tags: [RBAC]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Chi tiết vai trò }
 *       404: { description: NOT_FOUND }
 *   put:
 *     summary: Cập nhật vai trò hoặc thay toàn bộ ma trận quyền
 *     description: >
 *       Không thể tự sửa vai trò của chính mình. Chỉ SUPER_ADMIN được sửa vai trò hệ thống
 *       hoặc vai trò chứa system.manage / rbac.manage. Không thể cấp quyền mình không có.
 *     tags: [RBAC]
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
 *               description: { type: string, nullable: true }
 *               permissions: { type: array, items: { type: string } }
 *     responses:
 *       200: { description: Đã cập nhật vai trò }
 *       400: { description: VALIDATION_ERROR hoặc UNKNOWN_PERMISSION }
 *       403: { description: PRIVILEGE_ESCALATION_BLOCKED }
 *       404: { description: NOT_FOUND }
 *   delete:
 *     summary: Xóa vai trò tùy chỉnh chưa gán cho ai
 *     tags: [RBAC]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Đã xóa vai trò }
 *       403: { description: PRIVILEGE_ESCALATION_BLOCKED }
 *       404: { description: NOT_FOUND }
 *       409: { description: ROLE_IS_SYSTEM hoặc ROLE_IN_USE }
 */
rbacRouter.get('/roles/:id', requirePermission('rbac.view'), asyncHandler(getRoleController));
rbacRouter.put(
  '/roles/:id',
  requirePermission('rbac.manage'),
  validateBody(updateRoleSchema),
  asyncHandler(updateRoleController),
);
rbacRouter.delete(
  '/roles/:id',
  requirePermission('rbac.manage'),
  asyncHandler(deleteRoleController),
);

/**
 * @openapi
 * /api/rbac/users/{userId}/roles:
 *   put:
 *     summary: Gán lại toàn bộ vai trò cho một người dùng
 *     description: >
 *       Không thể tự đổi vai trò của chính mình. Không thể gán vai trò chứa quyền mình không có
 *       hoặc vai trò đặc quyền nếu không phải SUPER_ADMIN.
 *     tags: [RBAC]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: userId
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [roleIds]
 *             properties:
 *               roleIds: { type: array, items: { type: string, format: uuid } }
 *     responses:
 *       200: { description: Đã cập nhật vai trò người dùng }
 *       400: { description: VALIDATION_ERROR hoặc UNKNOWN_ROLE }
 *       403: { description: PRIVILEGE_ESCALATION_BLOCKED }
 *       404: { description: NOT_FOUND }
 */
rbacRouter.put(
  '/users/:userId/roles',
  requirePermission('rbac.manage'),
  validateBody(setUserRolesSchema),
  asyncHandler(setUserRolesController),
);
