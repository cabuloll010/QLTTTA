import { Router } from 'express';
import { prisma } from '../../config/prisma';
import { authenticate } from '../../middlewares/auth';
import { asyncHandler } from '../../middlewares/errorHandler';
import { requireAnyPermission, requirePermission } from '../../middlewares/rbac';
import { scopeGuard } from '../../middlewares/scopeGuard';
import { validateBody } from '../../middlewares/validate';
import { validateQuery } from '../../middlewares/validateQuery';
import {
  createLeadActivityController,
  getLeadController,
  listCounselorsController,
  listCrmBranchesController,
  listLeadsController,
  updateLeadController,
} from './crm.controller';
import { createLeadActivitySchema, leadListQuerySchema, updateLeadSchema } from './crm.schema';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function leadScope(req: { params: { id?: string | string[] } }) {
  const id = String(req.params.id ?? '');
  if (!UUID_RE.test(id)) return null;
  const lead = await prisma.lead.findUnique({ where: { id }, select: { branchId: true } });
  return lead ? { branchId: lead.branchId } : null;
}

export const crmRouter = Router();
crmRouter.use(authenticate);

/**
 * @openapi
 * /api/crm/leads:
 *   get:
 *     summary: Danh sách Lead CRM có lọc, tìm kiếm và phân trang server-side
 *     description: Người dùng bị giới hạn chặt vào branchId của tài khoản; Lead chưa gán chi nhánh chỉ hiển thị cho role toàn chuỗi có system.manage.
 *     tags: [CRM Tuyển sinh]
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: query
 *         name: q
 *         schema: { type: string, maxLength: 100 }
 *       - in: query
 *         name: status
 *         schema: { type: string, enum: [NEW, CONTACTED, TEST_SCHEDULED, TESTED, ENROLLED, LOST] }
 *       - in: query
 *         name: source
 *         schema: { type: string, enum: [WEBSITE, FACEBOOK, GOOGLE, REFERRAL, WALK_IN, EVENT] }
 *       - in: query
 *         name: counselorId
 *         schema: { type: string, format: uuid }
 *       - in: query
 *         name: branchId
 *         schema: { type: string, format: uuid }
 *       - in: query
 *         name: page
 *         schema: { type: integer, minimum: 1, default: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, minimum: 1, maximum: 100, default: 50 }
 *       - in: query
 *         name: sortBy
 *         schema: { type: string, enum: [createdAt, updatedAt, fullName, phone, source, status], default: createdAt }
 *       - in: query
 *         name: sortOrder
 *         schema: { type: string, enum: [asc, desc], default: desc }
 *     responses:
 *       200: { description: Lead trong phạm vi chi nhánh và số lượng theo từng trạng thái }
 *       400: { description: VALIDATION_ERROR }
 *       401: { description: UNAUTHORIZED }
 *       403: { description: FORBIDDEN }
 */
crmRouter.get('/leads', requirePermission('crm.view'), validateQuery(leadListQuerySchema), asyncHandler(listLeadsController));

/** @openapi
 * /api/crm/counselors:
 *   get:
 *     summary: Danh sách tư vấn viên ACTIVE có quyền CRM trong phạm vi chi nhánh
 *     tags: [CRM Tuyển sinh]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: Tư vấn viên hợp lệ để gán Lead }
 *       403: { description: FORBIDDEN }
 */
crmRouter.get('/counselors', requirePermission('crm.assign'), asyncHandler(listCounselorsController));

/** @openapi
 * /api/crm/branches:
 *   get:
 *     summary: Danh sách chi nhánh trong phạm vi để lọc và gán chi nhánh cho Lead
 *     tags: [CRM Tuyển sinh]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: Chi nhánh có thể gán cho Lead }
 *       403: { description: FORBIDDEN }
 */
crmRouter.get('/branches', requirePermission('crm.view'), asyncHandler(listCrmBranchesController));

/** @openapi
 * /api/crm/leads/{id}:
 *   get:
 *     summary: Chi tiết Lead và nhật ký chăm sóc
 *     tags: [CRM Tuyển sinh]
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Lead và hoạt động chăm sóc }
 *       403: { description: FORBIDDEN }
 *       404: { description: NOT_FOUND }
 *   put:
 *     summary: Cập nhật trạng thái, tư vấn viên, chi nhánh hoặc ghi chú Lead
 *     description: Kiểm tra tư vấn viên ACTIVE, có quyền CRM và đúng chi nhánh. Mọi thay đổi trạng thái, LeadActivity và AuditLog được ghi trong một transaction.
 *     tags: [CRM Tuyển sinh]
 *     security: [{ bearerAuth: [] }]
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
 *               status: { type: string, enum: [NEW, CONTACTED, TEST_SCHEDULED, TESTED, ENROLLED, LOST] }
 *               counselorId: { type: string, format: uuid, nullable: true }
 *               branchId: { type: string, format: uuid, nullable: true, description: 'Chỉ system.manage được gán/đổi chi nhánh.' }
 *               lostReason: { type: string, nullable: true }
 *               note: { type: string, nullable: true }
 *     responses:
 *       200: { description: Đã cập nhật Lead }
 *       400: { description: VALIDATION_ERROR hoặc tư vấn viên không hợp lệ }
 *       403: { description: FORBIDDEN }
 *       404: { description: NOT_FOUND }
 */
crmRouter.get('/leads/:id', requirePermission('crm.view'), scopeGuard(leadScope, { entity: 'Lead', mode: 'BRANCH' }), asyncHandler(getLeadController));
crmRouter.put('/leads/:id', requireAnyPermission(['crm.update', 'crm.assign']), validateBody(updateLeadSchema), scopeGuard(leadScope, { entity: 'Lead', mode: 'BRANCH' }), asyncHandler(updateLeadController));

/** @openapi
 * /api/crm/leads/{id}/activities:
 *   post:
 *     summary: Ghi nhật ký cuộc gọi, email hoặc ghi chú chăm sóc Lead
 *     description: LeadActivity và AuditLog được ghi chung transaction, luôn kiểm tra scope Lead.branchId.
 *     tags: [CRM Tuyển sinh]
 *     security: [{ bearerAuth: [] }]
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
 *             required: [type, content]
 *             properties:
 *               type: { type: string, enum: [CALL, EMAIL, NOTE] }
 *               content: { type: string, minLength: 3, maxLength: 2000 }
 *               nextStep: { type: string, format: date-time }
 *     responses:
 *       201: { description: Đã ghi nhật ký chăm sóc }
 *       400: { description: VALIDATION_ERROR }
 *       403: { description: FORBIDDEN }
 *       404: { description: NOT_FOUND }
 */
crmRouter.post('/leads/:id/activities', requireAnyPermission(['crm.update']), validateBody(createLeadActivitySchema), scopeGuard(leadScope, { entity: 'Lead', mode: 'BRANCH' }), asyncHandler(createLeadActivityController));
