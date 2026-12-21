import { Router } from 'express';
import { authenticate } from '../../middlewares/auth';
import { asyncHandler } from '../../middlewares/errorHandler';
import { requireAnyPermission, requirePermission } from '../../middlewares/rbac';
import { validateBody } from '../../middlewares/validate';
import { createVietQrController, listRefundsController, overdueController, rejectRefundController, requestRefundController, approveRefundController, simulateWebhookController, webhookController } from './payments.controller';
import { createVietQrSchema, refundSchema, webhookSchema } from './payments.schema';
import { z } from 'zod';

const reviewSchema = z.object({ note: z.string().trim().max(500).optional() }).strict();
export const publicPaymentsRouter = Router();
/** Public VietQR settlement webhook. HMAC is verified against VIETQR_WEBHOOK_SECRET. */
publicPaymentsRouter.post('/webhooks/vietqr', validateBody(webhookSchema), asyncHandler(webhookController));
export const paymentsRouter = Router();
paymentsRouter.use(authenticate);

/**
 * @openapi
 * /api/finance/invoices/{id}/vietqr:
 *   post:
 *     summary: Tạo VietQR động cho hóa đơn hoặc một đợt học phí
 *     description: Tạo Payment(PENDING, refCode duy nhất, expiresAt). Học viên chỉ tạo được cho hóa đơn của mình; nhân sự tài chính bị giới hạn chi nhánh.
 *     tags: [Tài chính — VietQR & Công nợ]
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: id, required: true, schema: { type: string, format: uuid } }]
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               installmentId: { type: string, format: uuid }
 *     responses:
 *       201: { description: Mã QR VietQR động và Payment đang chờ đối soát }
 *       403: { description: FORBIDDEN }
 *       409: { description: INVOICE_NOT_PAYABLE | INSTALLMENT_ALREADY_PAID }
 */
paymentsRouter.post('/invoices/:id/vietqr', requireAnyPermission(['finance.view', 'finance.payment_record', 'finance.invoice_manage']), validateBody(createVietQrSchema), asyncHandler(createVietQrController));

/**
 * @openapi
 * /api/finance/payments/simulate-webhook:
 *   post:
 *     summary: Giả lập đối soát VietQR sandbox cho demo
 *     description: Chỉ dùng trong demo đã bật ENABLE_DEMO_LOGIN; đi qua cùng luồng idempotency như webhook thật.
 *     tags: [Tài chính — VietQR & Công nợ]
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { type: object, required: [refCode, amount], properties: { refCode: { type: string }, amount: { type: number } } }
 *     responses:
 *       200: { description: Giao dịch đã đối soát }
 *       403: { description: DEMO_DISABLED | FORBIDDEN }
 */
paymentsRouter.post('/payments/simulate-webhook', requirePermission('finance.payment_record'), validateBody(webhookSchema), asyncHandler(simulateWebhookController));

/**
 * @openapi
 * /api/finance/debts/overdue:
 *   get:
 *     summary: Công nợ quá hạn
 *     tags: [Tài chính — VietQR & Công nợ]
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Danh sách hóa đơn quá hạn và tổng công nợ } }
 */
paymentsRouter.get('/debts/overdue', requirePermission('finance.view'), asyncHandler(overdueController));

/**
 * @openapi
 * /api/finance/refunds:
 *   get:
 *     summary: Danh sách yêu cầu hoàn tiền
 *     tags: [Tài chính — VietQR & Công nợ]
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Yêu cầu hoàn tiền trong phạm vi chi nhánh } }
 */
paymentsRouter.get('/refunds', requirePermission('finance.refund_approve'), asyncHandler(listRefundsController));

/**
 * @openapi
 * /api/finance/invoices/{id}/refunds:
 *   post:
 *     summary: Gửi yêu cầu hoàn tiền cho hóa đơn đã thanh toán
 *     tags: [Tài chính — VietQR & Công nợ]
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: id, required: true, schema: { type: string, format: uuid } }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { type: object, required: [reason], properties: { reason: { type: string } } }
 *     responses: { 201: { description: Yêu cầu hoàn tiền chờ duyệt } }
 */
paymentsRouter.post('/invoices/:id/refunds', requireAnyPermission(['finance.payment_record', 'finance.invoice_manage', 'finance.view']), validateBody(refundSchema), asyncHandler(requestRefundController));
paymentsRouter.post('/refunds/:id/approve', requirePermission('finance.refund_approve'), validateBody(reviewSchema), asyncHandler(approveRefundController));
paymentsRouter.post('/refunds/:id/reject', requirePermission('finance.refund_approve'), validateBody(reviewSchema), asyncHandler(rejectRefundController));
