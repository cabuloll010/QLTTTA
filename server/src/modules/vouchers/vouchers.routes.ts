import { Router, type RequestHandler } from 'express';
import { authenticate } from '../../middlewares/auth';
import { asyncHandler } from '../../middlewares/errorHandler';
import { requireAnyPermission, requirePermission } from '../../middlewares/rbac';
import { validateBody } from '../../middlewares/validate';
import { validateQuery } from '../../middlewares/validateQuery';
import { writeAudit, metaFromRequest } from '../audit/audit.service';
import { AppError } from '../../utils/apiResponse';
import {
  createVoucherController,
  deleteVoucherController,
  getVoucherController,
  listVoucherOptionsController,
  listVouchersController,
  redeemVoucherController,
  updateVoucherController,
  validateVoucherController,
} from './vouchers.controller';
import {
  applyVoucherSchema,
  createVoucherSchema,
  updateVoucherSchema,
  voucherListQuerySchema,
} from './vouchers.schema';

/**
 * Cho phép kiểm tra/áp dụng mã với kế toán (finance.invoice_manage),
 * tư vấn viên (mọi quyền crm.*) hoặc giáo vụ/ghi danh (enrollment.create).
 */
function requireVoucherApplyPermission(): RequestHandler {
  return asyncHandler(async (req, _res, next) => {
    const ctx = req.auth;
    if (!ctx) throw new AppError(401, 'UNAUTHORIZED', 'Thiếu token xác thực');
    const allowed =
      ctx.permissions.has('finance.invoice_manage') ||
      ctx.permissions.has('enrollment.create') ||
      Array.from(ctx.permissions).some((code) => code.startsWith('crm.'));
    if (!allowed) {
      await writeAudit({
        actorId: ctx.id,
        action: 'AUTHZ_DENIED',
        entity: 'Permission',
        entityId: 'finance.invoice_manage|crm.*|enrollment.create',
        after: { permissions: ['finance.invoice_manage', 'crm.*', 'enrollment.create'], method: req.method, path: req.originalUrl },
        meta: metaFromRequest(req),
      });
      throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền thực hiện thao tác này');
    }
    next();
  });
}

export const vouchersRouter = Router();
vouchersRouter.use(authenticate);

/**
 * @openapi
 * /api/vouchers:
 *   get:
 *     summary: Danh sách voucher, học bổng và combo có lọc, sắp xếp, phân trang server-side
 *     description: Tài khoản chi nhánh chỉ thấy voucher của chi nhánh mình và voucher toàn chuỗi (branchId = null); không thấy voucher chi nhánh khác.
 *     tags: [Voucher & Học bổng]
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: query
 *         name: q
 *         schema: { type: string, maxLength: 100 }
 *       - in: query
 *         name: state
 *         schema: { type: string, enum: [ACTIVE, INACTIVE, UPCOMING, EXPIRED, EXHAUSTED] }
 *       - in: query
 *         name: discountType
 *         schema: { type: string, enum: [PERCENT, FIXED_AMOUNT] }
 *       - in: query
 *         name: isCombo
 *         schema: { type: boolean }
 *       - in: query
 *         name: branchId
 *         schema: { type: string, format: uuid }
 *       - in: query
 *         name: courseId
 *         schema: { type: string, format: uuid }
 *       - in: query
 *         name: page
 *         schema: { type: integer, minimum: 1, default: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, minimum: 1, maximum: 100, default: 20 }
 *       - in: query
 *         name: sortBy
 *         schema: { type: string, enum: [createdAt, startsAt, endsAt, code, discountValue, usageLimit, usedCount], default: createdAt }
 *       - in: query
 *         name: sortOrder
 *         schema: { type: string, enum: [asc, desc], default: desc }
 *     responses:
 *       200: { description: Danh sách voucher trong phạm vi chi nhánh }
 *       400: { description: VALIDATION_ERROR }
 *       401: { description: UNAUTHORIZED }
 *       403: { description: FORBIDDEN }
 *   post:
 *     summary: Tạo voucher, học bổng hoặc combo liên khóa
 *     description: Chỉ tài khoản có finance.invoice_manage. Voucher toàn chuỗi (branchId = null) chỉ role toàn chuỗi (system.manage) được tạo.
 *     tags: [Voucher & Học bổng]
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [code, name, discountType, discountValue, usageLimit, startsAt, endsAt]
 *             properties:
 *               code: { type: string, example: MERIDIAN15 }
 *               name: { type: string, example: Ưu đãi nhập học 15% }
 *               branchId: { type: string, format: uuid, nullable: true }
 *               courseId: { type: string, format: uuid, nullable: true }
 *               discountType: { type: string, enum: [PERCENT, FIXED_AMOUNT] }
 *               discountValue: { type: number, example: 15 }
 *               minOrderAmount: { type: number, example: 1000000 }
 *               maxDiscount: { type: number, nullable: true, example: 500000 }
 *               usageLimit: { type: integer, minimum: 1, example: 100 }
 *               startsAt: { type: string, format: date-time }
 *               endsAt: { type: string, format: date-time }
 *               isActive: { type: boolean, default: true }
 *               isCombo: { type: boolean, default: false }
 *     responses:
 *       201: { description: Đã tạo voucher }
 *       400: { description: VALIDATION_ERROR }
 *       403: { description: FORBIDDEN }
 *       409: { description: VOUCHER_CODE_EXISTS }
 */
vouchersRouter.get('/', requirePermission('finance.invoice_manage'), validateQuery(voucherListQuerySchema), asyncHandler(listVouchersController));
vouchersRouter.post('/', requirePermission('finance.invoice_manage'), validateBody(createVoucherSchema), asyncHandler(createVoucherController));

/**
 * @openapi
 * /api/vouchers/options:
 *   get:
 *     summary: Danh sách chi nhánh và khóa học để lọc/tạo voucher
 *     tags: [Voucher & Học bổng]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: Chi nhánh, khóa học trong phạm vi quản lý }
 *       403: { description: FORBIDDEN }
 */
vouchersRouter.get('/options', requirePermission('finance.invoice_manage'), asyncHandler(listVoucherOptionsController));

/**
 * @openapi
 * /api/vouchers/validate:
 *   post:
 *     summary: Kiểm tra mã ưu đãi và tính giảm giá phía server (không trừ lượt)
 *     description: Trả về subtotal/discountAmount/finalAmount do server tính, bỏ qua mọi discountAmount client gửi lên. Quyền finance.invoice_manage, crm.* hoặc enrollment.create.
 *     tags: [Voucher & Học bổng]
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [code, subtotal]
 *             properties:
 *               code: { type: string, example: MERIDIAN10 }
 *               subtotal: { type: number, example: 5000000 }
 *               branchId: { type: string, format: uuid, nullable: true }
 *               courseId: { type: string, format: uuid, nullable: true }
 *     responses:
 *       200: { description: Mã hợp lệ kèm số tiền giảm do server tính }
 *       400: { description: VOUCHER_INACTIVE | VOUCHER_EXPIRED | VOUCHER_NOT_STARTED | VOUCHER_BRANCH_MISMATCH | VOUCHER_COURSE_MISMATCH | VOUCHER_MIN_ORDER_NOT_MET }
 *       403: { description: FORBIDDEN }
 *       404: { description: VOUCHER_NOT_FOUND }
 *       409: { description: VOUCHER_USAGE_LIMIT_REACHED }
 */
vouchersRouter.post('/validate', requireVoucherApplyPermission(), validateBody(applyVoucherSchema), asyncHandler(validateVoucherController));

/**
 * @openapi
 * /api/vouchers/redeem:
 *   post:
 *     summary: Áp mã và trừ lượt nguyên tử trong DB transaction
 *     description: Kiểm tra hạn/lượt/chi nhánh/khóa/đơn tối thiểu rồi trừ usedCount bằng updateMany có điều kiện usedCount < usageLimit; nếu đua lượt cuối trả 409 VOUCHER_USAGE_LIMIT_REACHED. Ghi AuditLog VOUCHER_REDEEMED.
 *     tags: [Voucher & Học bổng]
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [code, subtotal]
 *             properties:
 *               code: { type: string, example: MERIDIAN10 }
 *               subtotal: { type: number, example: 5000000 }
 *               branchId: { type: string, format: uuid, nullable: true }
 *               courseId: { type: string, format: uuid, nullable: true }
 *     responses:
 *       200: { description: Đã áp mã và trừ lượt thành công }
 *       400: { description: Mã không hợp lệ hoặc không đủ điều kiện }
 *       403: { description: FORBIDDEN }
 *       404: { description: VOUCHER_NOT_FOUND }
 *       409: { description: VOUCHER_USAGE_LIMIT_REACHED }
 */
vouchersRouter.post('/redeem', requireAnyPermission(['finance.invoice_manage', 'enrollment.create']), validateBody(applyVoucherSchema), asyncHandler(redeemVoucherController));

/**
 * @openapi
 * /api/vouchers/{id}:
 *   get:
 *     summary: Chi tiết voucher trong phạm vi được xem
 *     tags: [Voucher & Học bổng]
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Chi tiết voucher }
 *       403: { description: FORBIDDEN }
 *       404: { description: NOT_FOUND }
 *   put:
 *     summary: Cập nhật voucher (không đổi mã); voucher toàn chuỗi chỉ role toàn chuỗi
 *     description: Không thể giảm usageLimit dưới usedCount (409). Tắt kích hoạt bằng isActive=false. Ghi AuditLog VOUCHER_UPDATED.
 *     tags: [Voucher & Học bổng]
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
 *               name: { type: string }
 *               branchId: { type: string, format: uuid, nullable: true }
 *               courseId: { type: string, format: uuid, nullable: true }
 *               discountType: { type: string, enum: [PERCENT, FIXED_AMOUNT] }
 *               discountValue: { type: number }
 *               minOrderAmount: { type: number }
 *               maxDiscount: { type: number, nullable: true }
 *               usageLimit: { type: integer }
 *               startsAt: { type: string, format: date-time }
 *               endsAt: { type: string, format: date-time }
 *               isActive: { type: boolean }
 *               isCombo: { type: boolean }
 *     responses:
 *       200: { description: Đã cập nhật voucher }
 *       400: { description: VALIDATION_ERROR }
 *       403: { description: FORBIDDEN }
 *       404: { description: NOT_FOUND }
 *       409: { description: VOUCHER_USAGE_LIMIT_BELOW_USED }
 *   delete:
 *     summary: Xóa voucher chưa gắn hóa đơn
 *     description: Nếu voucher đã có hóa đơn trả 409 VOUCHER_IN_USE; hãy tắt isActive thay thế.
 *     tags: [Voucher & Học bổng]
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Đã xóa voucher }
 *       403: { description: FORBIDDEN }
 *       404: { description: NOT_FOUND }
 *       409: { description: VOUCHER_IN_USE }
 */
vouchersRouter.get('/:id', requirePermission('finance.invoice_manage'), asyncHandler(getVoucherController));
vouchersRouter.put('/:id', requirePermission('finance.invoice_manage'), validateBody(updateVoucherSchema), asyncHandler(updateVoucherController));
vouchersRouter.delete('/:id', requirePermission('finance.invoice_manage'), asyncHandler(deleteVoucherController));
