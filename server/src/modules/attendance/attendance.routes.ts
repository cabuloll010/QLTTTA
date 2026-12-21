import { Router } from 'express';
import { authenticate } from '../../middlewares/auth';
import { asyncHandler } from '../../middlewares/errorHandler';
import { requireAnyPermission, requirePermission } from '../../middlewares/rbac';
import { validateBody } from '../../middlewares/validate';
import { validateQuery } from '../../middlewares/validateQuery';
import { attendanceListController, logController, manualController, openQrController, qrCheckinController, sessionsController } from './attendance.controller';
import { manualAttendanceSchema, qrCheckinSchema, sessionListQuerySchema, sessionLogSchema } from './attendance.schema';
export const attendanceRouter = Router();
attendanceRouter.use(authenticate);
/** @openapi
 * /api/attendance/sessions:
 *   get:
 *     summary: Buổi học của giảng viên đang đăng nhập
 *     tags: [Học vụ & Điểm danh]
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Danh sách buổi học trong phạm vi giảng viên } }
 */
attendanceRouter.get('/sessions', requirePermission('attendance.manage'), validateQuery(sessionListQuerySchema), asyncHandler(sessionsController));
/** @openapi
 * /api/attendance/sessions/{sessionId}/qr:
 *   post:
 *     summary: Mở hoặc xoay mã QR điểm danh (TTL 90 giây)
 *     tags: [Học vụ & Điểm danh]
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: sessionId, required: true, schema: { type: string, format: uuid } }]
 *     responses: { 201: { description: Phiên QR mới } }
 */
attendanceRouter.post('/sessions/:sessionId/qr', requirePermission('attendance.manage'), asyncHandler(openQrController));
attendanceRouter.get('/sessions/:sessionId/records', requireAnyPermission(['attendance.manage', 'attendance.view']), asyncHandler(attendanceListController));
attendanceRouter.put('/sessions/:sessionId/records/:enrollmentId', requirePermission('attendance.manage'), validateBody(manualAttendanceSchema), asyncHandler(manualController));
attendanceRouter.put('/sessions/:sessionId/log', requirePermission('attendance.manage'), validateBody(sessionLogSchema), asyncHandler(logController));
attendanceRouter.post('/check-in', requirePermission('attendance.checkin'), validateBody(qrCheckinSchema), asyncHandler(qrCheckinController));
