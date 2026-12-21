import { Router } from 'express';
import { authenticate } from '../../middlewares/auth';
import { asyncHandler } from '../../middlewares/errorHandler';
import { requireAnyPermission, requirePermission } from '../../middlewares/rbac';
import { validateBody } from '../../middlewares/validate';
import { validateQuery } from '../../middlewares/validateQuery';
import { adjustPayrollController, finalizePayrollsController, generateTeachingLogsController, listPayrollsController, listTeachingLogsController, transitionPayrollStatusController, updateTeachingLogController } from './payroll.controller';
import { payrollAdjustSchema, payrollFinalizeSchema, payrollListSchema, payrollStatusSchema, teachingLogGenerateSchema, teachingLogUpdateSchema } from './payroll.schema';

export const payrollRouter = Router();
payrollRouter.use(authenticate);

/**
 * @openapi
 * /api/payroll/teaching-logs:
 *   get:
 *     summary: Chấm công giờ dạy thực tế theo tháng/chi nhánh/giáo viên
 *     tags: [Nhân sự & Bảng lương]
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: query, name: monthKey, schema: { type: string, pattern: '^\\d{4}-(0[1-9]|1[0-2])$' } }
 *       - { in: query, name: branchId, schema: { type: string, format: uuid } }
 *       - { in: query, name: q, schema: { type: string } }
 *       - { in: query, name: page, schema: { type: integer, default: 1 } }
 *       - { in: query, name: limit, schema: { type: integer, default: 50 } }
 *     responses:
 *       200: { description: Danh sách công dạy trong phạm vi được xem }
 *       403: { description: FORBIDDEN }
 */
payrollRouter.get('/teaching-logs', requireAnyPermission(['payroll.manage', 'payroll.approve', 'payroll.view_own']), validateQuery(payrollListSchema), asyncHandler(listTeachingLogsController));

/**
 * @openapi
 * /api/payroll/teaching-logs/generate:
 *   post:
 *     summary: Tổng hợp công dạy từ các buổi học hoàn thành (dạy chính/trợ giảng) vào TeachingLog tháng
 *     tags: [Nhân sự & Bảng lương]
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { type: object, required: [monthKey], properties: { monthKey: { type: string, example: '2026-12' }, branchId: { type: string, format: uuid } } }
 *     responses: { 201: { description: Đã tạo/cập nhật công dạy chưa chốt } }
 */
payrollRouter.post('/teaching-logs/generate', requirePermission('payroll.manage'), validateBody(teachingLogGenerateSchema), asyncHandler(generateTeachingLogsController));
payrollRouter.put('/teaching-logs/:logId', requirePermission('payroll.manage'), validateBody(teachingLogUpdateSchema), asyncHandler(updateTeachingLogController));

/**
 * @openapi
 * /api/payroll:
 *   get:
 *     summary: Danh sách bảng lương tháng theo chi nhánh
 *     tags: [Nhân sự & Bảng lương]
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: query, name: monthKey, schema: { type: string } }
 *       - { in: query, name: branchId, schema: { type: string, format: uuid } }
 *       - { in: query, name: status, schema: { type: string, enum: [DRAFT, REVIEWED, APPROVED, PAID] } }
 *       - { in: query, name: q, schema: { type: string } }
 *     responses: { 200: { description: Bảng lương trong phạm vi được xem } }
 */
payrollRouter.get('/', requireAnyPermission(['payroll.manage', 'payroll.approve', 'payroll.view_own']), validateQuery(payrollListSchema), asyncHandler(listPayrollsController));

/**
 * @openapi
 * /api/payroll/finalize:
 *   post:
 *     summary: Chốt bảng lương tháng từ TeachingLog (chỉ thay đổi bảng lương DRAFT)
 *     tags: [Nhân sự & Bảng lương]
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { type: object, required: [monthKey], properties: { monthKey: { type: string, example: '2026-12' }, branchId: { type: string, format: uuid } } }
 *     responses:
 *       200: { description: Bảng lương đã chốt }
 *       409: { description: NO_TEACHING_LOGS | PAYROLL_LOCKED }
 */
payrollRouter.post('/finalize', requirePermission('payroll.manage'), validateBody(payrollFinalizeSchema), asyncHandler(finalizePayrollsController));
payrollRouter.put('/:payrollId/adjust', requirePermission('payroll.manage'), validateBody(payrollAdjustSchema), asyncHandler(adjustPayrollController));
payrollRouter.post('/status', requireAnyPermission(['payroll.manage', 'payroll.approve']), validateBody(payrollStatusSchema), asyncHandler(transitionPayrollStatusController));
