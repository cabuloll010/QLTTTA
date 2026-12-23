import { Router } from 'express';
import { prisma } from '../../config/prisma';
import { authenticate } from '../../middlewares/auth';
import { asyncHandler } from '../../middlewares/errorHandler';
import { requireAnyPermission, requirePermission } from '../../middlewares/rbac';
import { scopeGuard } from '../../middlewares/scopeGuard';
import { validateBody } from '../../middlewares/validate';
import { validateQuery } from '../../middlewares/validateQuery';
import {
  createStudentController,
  getStudentController,
  listStudentsController,
  updateStudentController,
} from './students.controller';
import { createStudentSchema, studentListQuerySchema, updateStudentSchema } from './students.schema';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function studentScope(req: { params: { id?: string | string[] } }) {
  const id = String(req.params.id ?? '');
  if (!UUID_RE.test(id)) return null;
  const row = await prisma.studentProfile.findUnique({
    where: { id },
    select: { userId: true, user: { select: { branchId: true } } },
  });
  return row ? { ownerId: row.userId, branchId: row.user.branchId } : null;
}

export const studentsRouter = Router();
studentsRouter.use(authenticate);

/**
 * @openapi
 * /api/students:
 *   get:
 *     summary: Danh sách hồ sơ học viên kèm phụ huynh, công nợ tổng và bộ lọc URL
 *     description: Nhân sự xem trong phạm vi chi nhánh; học viên chỉ thấy hồ sơ của chính mình.
 *     tags: [Hồ sơ Học viên & Phụ huynh]
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: query
 *         name: q
 *         schema: { type: string, maxLength: 100 }
 *       - in: query
 *         name: status
 *         schema: { type: string, enum: [ACTIVE, RESERVED, GRADUATED, DROPPED] }
 *       - in: query
 *         name: branchId
 *         schema: { type: string, format: uuid }
 *       - in: query
 *         name: page
 *         schema: { type: integer, minimum: 1, default: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, minimum: 1, maximum: 100, default: 20 }
 *       - in: query
 *         name: sortBy
 *         schema: { type: string, enum: [joinedAt, studentCode, fullName, status], default: joinedAt }
 *       - in: query
 *         name: sortOrder
 *         schema: { type: string, enum: [asc, desc], default: desc }
 *     responses:
 *       200: { description: Danh sách hồ sơ học viên }
 *       400: { description: VALIDATION_ERROR }
 *       401: { description: UNAUTHORIZED }
 *       403: { description: FORBIDDEN }
 *   post:
 *     summary: Tạo hồ sơ học viên mới kèm tài khoản và thông tin phụ huynh
 *     description: Kiểm tra trùng số điện thoại/email với hồ sơ học viên khác; ghi AuditLog STUDENT_CREATED.
 *     tags: [Hồ sơ Học viên & Phụ huynh]
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [fullName]
 *             properties:
 *               fullName: { type: string, example: Nguyễn Minh Anh }
 *               email: { type: string, format: email }
 *               phone: { type: string, example: "0901234567" }
 *               branchId: { type: string, format: uuid }
 *               dateOfBirth: { type: string, format: date }
 *               gender: { type: string }
 *               address: { type: string }
 *               currentLevel: { type: string }
 *               parentName: { type: string }
 *               parentPhone: { type: string }
 *               parentEmail: { type: string, format: email }
 *               emergencyContact: { type: string }
 *               status: { type: string, enum: [ACTIVE, RESERVED, GRADUATED, DROPPED] }
 *     responses:
 *       201: { description: Đã tạo hồ sơ học viên }
 *       400: { description: VALIDATION_ERROR }
 *       403: { description: FORBIDDEN }
 *       409: { description: STUDENT_ALREADY_EXISTS }
 */
studentsRouter.get('/', requireAnyPermission(['enrollment.create', 'enrollment.approve', 'crm.view', 'class.manage', 'system.manage']), validateQuery(studentListQuerySchema), asyncHandler(listStudentsController));
studentsRouter.post('/', requirePermission('enrollment.create'), validateBody(createStudentSchema), asyncHandler(createStudentController));

/**
 * @openapi
 * /api/students/{id}:
 *   get:
 *     summary: Chi tiết hồ sơ học viên, lịch sử lớp học, hóa đơn và yêu cầu gần đây
 *     tags: [Hồ sơ Học viên & Phụ huynh]
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Chi tiết hồ sơ học viên }
 *       403: { description: FORBIDDEN }
 *       404: { description: NOT_FOUND }
 *   put:
 *     summary: Cập nhật hồ sơ học viên/phụ huynh
 *     description: Chặn IDOR theo chủ sở hữu/chi nhánh; ghi AuditLog STUDENT_UPDATED trước/sau.
 *     tags: [Hồ sơ Học viên & Phụ huynh]
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Đã cập nhật hồ sơ }
 *       400: { description: VALIDATION_ERROR }
 *       403: { description: FORBIDDEN }
 *       404: { description: NOT_FOUND }
 *       409: { description: STUDENT_ALREADY_EXISTS }
 */
studentsRouter.get('/:id', requirePermission('enrollment.view'), scopeGuard(studentScope, { entity: 'StudentProfile', mode: 'BRANCH' }), asyncHandler(getStudentController));
studentsRouter.put('/:id', requirePermission('enrollment.create'), validateBody(updateStudentSchema), scopeGuard(studentScope, { entity: 'StudentProfile', mode: 'BRANCH' }), asyncHandler(updateStudentController));
