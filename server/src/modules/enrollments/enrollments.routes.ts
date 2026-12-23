import { Router } from 'express';
import { prisma } from '../../config/prisma';
import { authenticate } from '../../middlewares/auth';
import { asyncHandler } from '../../middlewares/errorHandler';
import { requireAnyPermission, requirePermission } from '../../middlewares/rbac';
import { scopeGuard } from '../../middlewares/scopeGuard';
import { validateBody } from '../../middlewares/validate';
import { validateQuery } from '../../middlewares/validateQuery';
import {
  approveEnrollmentRequestController,
  createEnrollmentController,
  createEnrollmentRequestController,
  getEnrollmentController,
  getEnrollmentRequestController,
  listEnrollmentOptionsController,
  listEnrollmentRequestsController,
  listEnrollmentsController,
  reviewEnrollmentRequestController,
} from './enrollments.controller';
import {
  approveRequestSchema,
  createEnrollmentSchema,
  createRequestSchema,
  enrollmentListQuerySchema,
  requestListQuerySchema,
  reviewRequestSchema,
} from './enrollments.schema';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function enrollmentScope(req: { params: { id?: string | string[] } }) {
  const id = String(req.params.id ?? '');
  if (!UUID_RE.test(id)) return null;
  const row = await prisma.enrollment.findUnique({ where: { id }, select: { student: { select: { userId: true } }, class: { select: { branchId: true } } } });
  return row ? { ownerId: row.student.userId, branchId: row.class.branchId } : null;
}

async function requestScope(req: { params: { requestId?: string | string[] } }) {
  const id = String(req.params.requestId ?? '');
  if (!UUID_RE.test(id)) return null;
  const row = await prisma.enrollmentRequest.findUnique({ where: { id }, select: { enrollment: { select: { student: { select: { userId: true } }, class: { select: { branchId: true } } } } } });
  return row ? { ownerId: row.enrollment.student.userId, branchId: row.enrollment.class.branchId } : null;
}

export const enrollmentsRouter = Router();
enrollmentsRouter.use(authenticate);

/**
 * @openapi
 * /api/enrollments/options:
 *   get:
 *     summary: Danh sách lớp đang mở kèm sĩ số còn trống để ghi danh
 *     tags: [Ghi danh & Yêu cầu duyệt 2 bước]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: Lớp học và suất còn lại trong phạm vi chi nhánh }
 *       403: { description: FORBIDDEN }
 */
enrollmentsRouter.get('/enrollments/options', requireAnyPermission(['enrollment.create', 'enrollment.approve', 'system.manage', 'crm.view', 'class.manage']), asyncHandler(listEnrollmentOptionsController));

/**
 * @openapi
 * /api/enrollments:
 *   get:
 *     summary: Danh sách ghi danh, công nợ và yêu cầu gần đây
 *     tags: [Ghi danh & Yêu cầu duyệt 2 bước]
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: query
 *         name: q
 *         schema: { type: string, maxLength: 100 }
 *       - in: query
 *         name: status
 *         schema: { type: string, enum: [ACTIVE, RESERVED, TRANSFERRED, COMPLETED, DROPPED] }
 *       - in: query
 *         name: classId
 *         schema: { type: string, format: uuid }
 *       - in: query
 *         name: studentId
 *         schema: { type: string, format: uuid }
 *       - in: query
 *         name: branchId
 *         schema: { type: string, format: uuid }
 *       - in: query
 *         name: page
 *         schema: { type: integer, minimum: 1, default: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, minimum: 1, maximum: 100, default: 20 }
 *     responses:
 *       200: { description: Danh sách ghi danh }
 *       400: { description: VALIDATION_ERROR }
 *       403: { description: FORBIDDEN }
 *   post:
 *     summary: Ghi danh học viên hoặc chuyển Lead thành học viên trong transaction nguyên tử
 *     description: >
 *       Khóa dòng Class (FOR UPDATE) để chống race sĩ số, kiểm tra trùng lịch chiều học viên,
 *       tính học phí/giảm giá phía server bằng Prisma.Decimal và áp voucher bằng applyVoucherInTx
 *       trong CÙNG transaction. Nếu hết chỗ/trùng lịch/lỗi bất kỳ thì rollback toàn bộ, không trừ oan lượt voucher.
 *       Lead chuyển đổi được cập nhật ENROLLED + convertedAt trong cùng transaction và tái sử dụng StudentProfile theo tài khoản/SĐT/email.
 *     tags: [Ghi danh & Yêu cầu duyệt 2 bước]
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [classId]
 *             properties:
 *               classId: { type: string, format: uuid }
 *               studentId: { type: string, format: uuid, nullable: true }
 *               leadId: { type: string, format: uuid, nullable: true }
 *               voucherCode: { type: string, example: MERIDIAN10 }
 *               note: { type: string }
 *     responses:
 *       201: { description: Ghi danh và hóa đơn công nợ đã tạo }
 *       400: { description: VALIDATION_ERROR }
 *       403: { description: FORBIDDEN }
 *       404: { description: NOT_FOUND }
 *       409: { description: CLASS_FULL, STUDENT_SCHEDULE_CONFLICT, ALREADY_ENROLLED, STUDENT_ALREADY_EXISTS, VOUCHER_USAGE_LIMIT_REACHED, ENROLLMENT_CONFLICT }
 */
enrollmentsRouter.get('/enrollments', requirePermission('enrollment.view'), validateQuery(enrollmentListQuerySchema), asyncHandler(listEnrollmentsController));
enrollmentsRouter.post('/enrollments', requirePermission('enrollment.create'), validateBody(createEnrollmentSchema), asyncHandler(createEnrollmentController));

/** @openapi
 * /api/enrollments/{id}:
 *   get:
 *     summary: Chi tiết ghi danh, hóa đơn công nợ và các yêu cầu 2 bước
 *     tags: [Ghi danh & Yêu cầu duyệt 2 bước]
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: id, required: true, schema: { type: string, format: uuid } }]
 *     responses:
 *       200: { description: Chi tiết ghi danh }
 *       403: { description: FORBIDDEN }
 *       404: { description: NOT_FOUND }
 */
enrollmentsRouter.get('/enrollments/:id', requirePermission('enrollment.view'), scopeGuard(enrollmentScope, { entity: 'Enrollment', mode: 'BRANCH' }), asyncHandler(getEnrollmentController));

/**
 * @openapi
 * /api/enrollments/{id}/requests:
 *   post:
 *     summary: Tạo yêu cầu bảo lưu, chuyển lớp, học bù hoặc nghỉ học (bước SUBMITTED)
 *     description: Yêu cầu chuyển lớp kiểm tra lớp đích và trùng lịch; lưu số buổi còn lại và chênh lệch học phí do server tính.
 *     tags: [Ghi danh & Yêu cầu duyệt 2 bước]
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: id, required: true, schema: { type: string, format: uuid } }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [type, reason]
 *             properties:
 *               type: { type: string, enum: [RESERVE, TRANSFER, MAKEUP, DROP] }
 *               reason: { type: string }
 *               toClassId: { type: string, format: uuid }
 *               effectiveDate: { type: string, format: date-time }
 *     responses:
 *       201: { description: Đã tạo yêu cầu chờ duyệt }
 *       400: { description: VALIDATION_ERROR }
 *       403: { description: FORBIDDEN }
 *       404: { description: NOT_FOUND }
 *       409: { description: REQUEST_PENDING, STUDENT_SCHEDULE_CONFLICT, TARGET_CLASS_NOT_ENROLLABLE }
 */
enrollmentsRouter.post('/enrollments/:id/requests', requirePermission('enrollment.request'), validateBody(createRequestSchema), scopeGuard(enrollmentScope, { entity: 'Enrollment', mode: 'BRANCH' }), asyncHandler(createEnrollmentRequestController));

/**
 * @openapi
 * /api/enrollment-requests:
 *   get:
 *     summary: Danh sách yêu cầu bảo lưu/chuyển lớp/học bù
 *     tags: [Ghi danh & Yêu cầu duyệt 2 bước]
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: query
 *         name: status
 *         schema: { type: string, enum: [SUBMITTED, MANAGER_REVIEWED, APPROVED, REJECTED, CANCELLED] }
 *       - in: query
 *         name: type
 *         schema: { type: string, enum: [RESERVE, TRANSFER, MAKEUP, DROP] }
 *       - in: query
 *         name: branchId
 *         schema: { type: string, format: uuid }
 *       - in: query
 *         name: page
 *         schema: { type: integer, minimum: 1, default: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, minimum: 1, maximum: 100, default: 20 }
 *     responses:
 *       200: { description: Danh sách yêu cầu }
 *       403: { description: FORBIDDEN }
 */
enrollmentsRouter.get('/enrollment-requests', requirePermission('enrollment.view'), validateQuery(requestListQuerySchema), asyncHandler(listEnrollmentRequestsController));

/** @openapi
 * /api/enrollment-requests/{requestId}:
 *   get:
 *     summary: Chi tiết một yêu cầu 2 bước
 *     tags: [Ghi danh & Yêu cầu duyệt 2 bước]
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: requestId, required: true, schema: { type: string, format: uuid } }]
 *     responses:
 *       200: { description: Chi tiết yêu cầu }
 *       403: { description: FORBIDDEN }
 *       404: { description: NOT_FOUND }
 */
enrollmentsRouter.get('/enrollment-requests/:requestId', requirePermission('enrollment.view'), scopeGuard(requestScope, { entity: 'EnrollmentRequest', mode: 'BRANCH' }), asyncHandler(getEnrollmentRequestController));

/** @openapi
 * /api/enrollment-requests/{requestId}/review:
 *   post:
 *     summary: Duyệt bước 1 — xác nhận (SUBMITTED → MANAGER_REVIEWED)
 *     tags: [Ghi danh & Yêu cầu duyệt 2 bước]
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: requestId, required: true, schema: { type: string, format: uuid } }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { type: object, properties: { decision: { type: string, enum: [REVIEW, REJECT] }, note: { type: string } } }
 *     responses:
 *       200: { description: Yêu cầu đã qua bước duyệt 1 }
 *       403: { description: FORBIDDEN }
 *       404: { description: NOT_FOUND }
 *       409: { description: REQUEST_STATUS_INVALID, CLASS_FULL, STUDENT_SCHEDULE_CONFLICT }
 */
enrollmentsRouter.post('/enrollment-requests/:requestId/review', requirePermission('enrollment.approve'), validateBody(reviewRequestSchema), scopeGuard(requestScope, { entity: 'EnrollmentRequest', mode: 'BRANCH' }), asyncHandler(reviewEnrollmentRequestController));

/** @openapi
 * /api/enrollment-requests/{requestId}/approve:
 *   post:
 *     summary: Quyết định bước 2 — duyệt/từ chối (MANAGER_REVIEWED → APPROVED/REJECTED)
 *     description: RESERVE/DROP đổi trạng thái ghi danh, TRANSFER tạo ghi danh/hóa đơn điều chỉnh, MAKEUP lưu xác nhận; mọi cập nhật nguyên tử kèm AuditLog.
 *     tags: [Ghi danh & Yêu cầu duyệt 2 bước]
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: requestId, required: true, schema: { type: string, format: uuid } }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { type: object, required: [decision], properties: { decision: { type: string, enum: [APPROVE, REJECT] }, note: { type: string } } }
 *     responses:
 *       200: { description: Kết quả quyết định cuối }
 *       403: { description: FORBIDDEN }
 *       404: { description: NOT_FOUND }
 *       409: { description: REQUEST_STATUS_INVALID, CLASS_FULL, STUDENT_SCHEDULE_CONFLICT, NO_REMAINING_SESSIONS }
 */
enrollmentsRouter.post('/enrollment-requests/:requestId/approve', requirePermission('enrollment.approve'), validateBody(approveRequestSchema), scopeGuard(requestScope, { entity: 'EnrollmentRequest', mode: 'BRANCH' }), asyncHandler(approveEnrollmentRequestController));
