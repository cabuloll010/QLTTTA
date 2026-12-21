import { Router } from 'express';
import { authenticate } from '../../middlewares/auth';
import { asyncHandler } from '../../middlewares/errorHandler';
import { requireAnyPermission, requirePermission } from '../../middlewares/rbac';
import { validateBody } from '../../middlewares/validate';
import { validateQuery } from '../../middlewares/validateQuery';
import {
  createInvoiceController,
  downloadInvoicePdfController,
  emailInvoiceController,
  getInvoiceController,
  listInvoiceOptionsController,
  listInvoicesController,
  setInstallmentPlanController,
} from './finance.controller';
import { createInvoiceSchema, invoiceListSchema, receiptEmailSchema } from './finance.schema';
import { z } from 'zod';

const installmentPlanSchema = z.object({
  installmentCount: z.number().int().min(1).max(12),
  firstDueDate: z.iso.datetime({ offset: true }).optional(),
  intervalDays: z.number().int().min(1).max(365).default(30),
}).strict();

export const financeRouter = Router();
financeRouter.use(authenticate);

/**
 * @openapi
 * /api/finance/invoices:
 *   get:
 *     summary: Danh sách hóa đơn học phí, đợt trả góp và tình trạng thanh toán
 *     description: Nhân sự tài chính chỉ xem chi nhánh được gán; học viên chỉ xem hóa đơn của chính mình. Admin toàn chuỗi (system.manage) xem tất cả hoặc lọc theo branchId.
 *     tags: [Tài chính — Hóa đơn & Học phí]
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: query, name: q, schema: { type: string, maxLength: 100 } }
 *       - { in: query, name: status, schema: { type: string, enum: [UNPAID, PARTIAL, PAID, OVERDUE, CANCELLED, REFUNDED] } }
 *       - { in: query, name: branchId, schema: { type: string, format: uuid } }
 *       - { in: query, name: page, schema: { type: integer, minimum: 1, default: 1 } }
 *       - { in: query, name: limit, schema: { type: integer, minimum: 1, maximum: 100, default: 20 } }
 *     responses:
 *       200: { description: Danh sách hóa đơn trong phạm vi được xem }
 *       400: { description: VALIDATION_ERROR }
 *       403: { description: FORBIDDEN }
 *   post:
 *     summary: Lập hóa đơn học phí và chia đợt trả góp
 *     description: Không cho lập trùng hóa đơn hiệu lực cho cùng ghi danh. Tổng các đợt luôn bằng totalAmount (đồng VNĐ); chênh lệch làm tròn dồn vào đợt cuối.
 *     tags: [Tài chính — Hóa đơn & Học phí]
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [enrollmentId]
 *             properties:
 *               enrollmentId: { type: string, format: uuid }
 *               installmentCount: { type: integer, minimum: 1, maximum: 12, default: 1 }
 *               firstDueDate: { type: string, format: date-time }
 *               intervalDays: { type: integer, minimum: 1, maximum: 365, default: 30 }
 *               note: { type: string, maxLength: 500 }
 *     responses:
 *       201: { description: Hóa đơn và các đợt trả góp đã tạo }
 *       403: { description: FORBIDDEN }
 *       404: { description: NOT_FOUND }
 *       409: { description: INVOICE_EXISTS | INVALID_TUITION }
 */
financeRouter.get('/invoices', requirePermission('finance.view'), validateQuery(invoiceListSchema), asyncHandler(listInvoicesController));
/** @openapi
 * /api/finance/invoices/options:
 *   get:
 *     summary: Ghi danh chưa có hóa đơn hiệu lực để lập hóa đơn mới
 *     tags: [Tài chính — Hóa đơn & Học phí]
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Danh sách ghi danh đủ điều kiện lập hóa đơn } }
 */
financeRouter.get('/invoices/options', requirePermission('finance.invoice_manage'), asyncHandler(listInvoiceOptionsController));
financeRouter.post('/invoices', requirePermission('finance.invoice_manage'), validateBody(createInvoiceSchema), asyncHandler(createInvoiceController));

/** @openapi
 * /api/finance/invoices/{id}:
 *   get:
 *     summary: Chi tiết hóa đơn, đợt trả góp và giao dịch thanh toán
 *     tags: [Tài chính — Hóa đơn & Học phí]
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: id, required: true, schema: { type: string, format: uuid } }]
 *     responses:
 *       200: { description: Chi tiết hóa đơn }
 *       403: { description: FORBIDDEN }
 *       404: { description: NOT_FOUND }
 */
financeRouter.get('/invoices/:id', requirePermission('finance.view'), asyncHandler(getInvoiceController));

/** @openapi
 * /api/finance/invoices/{id}/installments:
 *   put:
 *     summary: Đặt hoặc đổi kế hoạch chia đợt trả góp khi hóa đơn chưa có thanh toán
 *     tags: [Tài chính — Hóa đơn & Học phí]
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: id, required: true, schema: { type: string, format: uuid } }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { type: object, required: [installmentCount], properties: { installmentCount: { type: integer, minimum: 1, maximum: 12 }, firstDueDate: { type: string, format: date-time }, intervalDays: { type: integer, minimum: 1, maximum: 365, default: 30 } } }
 *     responses:
 *       200: { description: Kế hoạch trả góp đã cập nhật }
 *       403: { description: FORBIDDEN }
 *       409: { description: INVOICE_HAS_PAYMENT | INVOICE_NOT_EDITABLE }
 */
financeRouter.put('/invoices/:id/installments', requirePermission('finance.invoice_manage'), validateBody(installmentPlanSchema), asyncHandler(setInstallmentPlanController));

/** @openapi
 * /api/finance/invoices/{id}/pdf:
 *   get:
 *     summary: Xuất PDF hóa đơn / biên lai thu học phí bằng Playwright
 *     description: File PDF lưu ngoài web root, kiểm tra phạm vi chi nhánh hoặc chủ sở hữu.
 *     tags: [Tài chính — Hóa đơn & Học phí]
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: id, required: true, schema: { type: string, format: uuid } }]
 *     responses:
 *       200: { description: Tệp PDF hóa đơn }
 *       403: { description: FORBIDDEN }
 *       404: { description: NOT_FOUND }
 */
financeRouter.get('/invoices/:id/pdf', requireAnyPermission(['finance.invoice_manage', 'finance.view']), asyncHandler(downloadInvoicePdfController));

/** @openapi
 * /api/finance/invoices/{id}/email:
 *   post:
 *     summary: Gửi hóa đơn PDF qua email bằng nodemailer
 *     description: Gửi cho phụ huynh (parentEmail) hoặc email học viên; nếu SMTP chưa cấu hình thì vẫn ghi AuditLog với sent=false.
 *     tags: [Tài chính — Hóa đơn & Học phí]
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: id, required: true, schema: { type: string, format: uuid } }]
 *     requestBody:
 *       content:
 *         application/json:
 *           schema: { type: object, properties: { email: { type: string, format: email } } }
 *     responses:
 *       200: { description: Kết quả gửi email và thông tin SMTP }
 *       403: { description: FORBIDDEN }
 */
financeRouter.post('/invoices/:id/email', requirePermission('finance.invoice_manage'), validateBody(receiptEmailSchema), asyncHandler(emailInvoiceController));
