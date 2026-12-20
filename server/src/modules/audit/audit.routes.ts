import { Router } from 'express';
import { authenticate } from '../../middlewares/auth';
import { asyncHandler } from '../../middlewares/errorHandler';
import { requirePermission } from '../../middlewares/rbac';
import { validateBody } from '../../middlewares/validate';
import { validateQuery } from '../../middlewares/validateQuery';
import {
  listAuditActorsController,
  listAuditLogsController,
  listSessionsController,
  revokeSessionController,
} from './audit.controller';
import { auditQuerySchema, revokeSessionSchema, sessionsQuerySchema } from './audit.schema';

export const auditRouter = Router();
auditRouter.use(authenticate);

/**
 * @openapi
 * /api/audit-logs:
 *   get:
 *     summary: Nhật ký kiểm toán phân trang, lọc theo người dùng, action và ngày
 *     description: Read-only; JSON before/after được sanitize trước khi trả về.
 *     tags: [An toàn & Giám sát]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: page
 *         schema: { type: integer, minimum: 1, default: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, minimum: 1, maximum: 100, default: 20 }
 *       - in: query
 *         name: actorId
 *         schema: { type: string, format: uuid }
 *       - in: query
 *         name: action
 *         schema: { type: string }
 *       - in: query
 *         name: from
 *         schema: { type: string, format: date }
 *       - in: query
 *         name: to
 *         schema: { type: string, format: date }
 *     responses:
 *       200: { description: Danh sách log và thông tin phân trang }
 *       400: { description: VALIDATION_ERROR }
 *       401: { description: UNAUTHORIZED }
 *       403: { description: FORBIDDEN }
 */
auditRouter.get(
  '/audit-logs',
  requirePermission('audit.view'),
  validateQuery(auditQuerySchema),
  asyncHandler(listAuditLogsController),
);

/**
 * @openapi
 * /api/audit-logs/sessions:
 *   get:
 *     summary: Danh sách phiên đăng nhập của chính mình hoặc user được phép giám sát
 *     description: Không trả token, refresh-token hash hay dữ liệu xác thực bí mật.
 *     tags: [An toàn & Giám sát]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: userId
 *         schema: { type: string, format: uuid }
 *         description: Chỉ SUPER_ADMIN có audit.manage mới được chỉ định user khác.
 *     responses:
 *       200: { description: Danh sách phiên tối đa 100 phiên gần nhất }
 *       401: { description: UNAUTHORIZED }
 *       403: { description: FORBIDDEN }
 */
auditRouter.get(
  '/audit-logs/actors',
  requirePermission('audit.view'),
  asyncHandler(listAuditActorsController),
);

auditRouter.get(
  '/audit-logs/sessions',
  validateQuery(sessionsQuerySchema),
  asyncHandler(listSessionsController),
);

/**
 * @openapi
 * /api/audit-logs/sessions/revoke:
 *   post:
 *     summary: Thu hồi phiên đăng nhập của chính mình hoặc user được phép giám sát
 *     description: User thường chỉ thu hồi phiên của mình; SUPER_ADMIN cần audit.manage để thu hồi phiên người khác.
 *     tags: [An toàn & Giám sát]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [sessionId]
 *             properties:
 *               sessionId: { type: string, format: uuid }
 *     responses:
 *       200: { description: Phiên đã thu hồi }
 *       400: { description: VALIDATION_ERROR }
 *       401: { description: UNAUTHORIZED }
 *       403: { description: FORBIDDEN }
 *       404: { description: NOT_FOUND }
 */
auditRouter.post(
  '/audit-logs/sessions/revoke',
  validateBody(revokeSessionSchema),
  asyncHandler(revokeSessionController),
);
