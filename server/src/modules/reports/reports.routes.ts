import { Router } from 'express';
import { authenticate } from '../../middlewares/auth';
import { asyncHandler } from '../../middlewares/errorHandler';
import { requireAnyPermission, requirePermission } from '../../middlewares/rbac';
import { validateQuery } from '../../middlewares/validateQuery';
import { dashboardController, reportExportController } from './reports.controller';
import { dashboardQuerySchema, exportQuerySchema } from './reports.schema';
export const reportsRouter = Router(); reportsRouter.use(authenticate);
/**
 * @openapi
 * /api/reports/dashboard:
 *   get:
 *     summary: 6 dashboard KPI theo quyền — quản trị, chi nhánh, tư vấn, kế toán, giảng viên, học viên
 *     description: Chỉ chọn perspective có quyền tương ứng; query dữ liệu thật từ module CRM, lớp, học phí, công nợ, lương, bài nộp, thông báo.
 *     tags: [Dashboard & Báo cáo]
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: query, name: perspective, schema: { type: string, enum: [SUPER_ADMIN, BRANCH_MANAGER, COUNSELOR, ACCOUNTANT, TEACHER, STUDENT] } }
 *       - { in: query, name: branchId, schema: { type: string, format: uuid } }
 *       - { in: query, name: month, schema: { type: string, example: '2026-12' } }
 *     responses:
 *       200: { description: KPI, chuỗi xu hướng và bảng dữ liệu theo góc nhìn }
 *       403: { description: FORBIDDEN }
 */
reportsRouter.get('/dashboard', requireAnyPermission(['system.manage', 'branch.view', 'class.manage', 'enrollment.approve', 'crm.view', 'finance.view', 'finance.export', 'payroll.manage', 'payroll.approve', 'payroll.view_own', 'lms.view', 'lms.grade', 'enrollment.view']), validateQuery(dashboardQuerySchema), asyncHandler(dashboardController));

/**
 * @openapi
 * /api/reports/{type}/export:
 *   get:
 *     summary: Xuất báo cáo ExcelJS (.xlsx) hoặc PDF (Playwright)
 *     description: Hỗ trợ classes, grades, payroll, debts, revenue; dữ liệu bị giới hạn theo quyền sở hữu/chi nhánh. Mỗi lần xuất ghi AuditLog.
 *     tags: [Dashboard & Báo cáo]
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: type, required: true, schema: { type: string, enum: [classes, grades, payroll, debts, revenue] } }
 *       - { in: query, name: format, schema: { type: string, enum: [xlsx, pdf], default: xlsx } }
 *       - { in: query, name: branchId, schema: { type: string, format: uuid } }
 *       - { in: query, name: monthKey, schema: { type: string, example: '2026-12' } }
 *       - { in: query, name: from, schema: { type: string, format: date } }
 *       - { in: query, name: to, schema: { type: string, format: date } }
 *     responses:
 *       200: { description: Tệp báo cáo với Content-Disposition }
 *       400: { description: VALIDATION_ERROR }
 *       403: { description: FORBIDDEN }
 */
reportsRouter.get('/:type/export', requireAnyPermission(['finance.export', 'class.view', 'lms.view', 'payroll.view_own', 'payroll.manage', 'payroll.approve']), validateQuery(exportQuerySchema), asyncHandler(reportExportController));
