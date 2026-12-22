import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { Prisma } from '@prisma/client';
import type { Request } from 'express';
import { prisma } from '../../config/prisma';
import { emitToUser } from '../../config/socket';
import { env } from '../../config/env';
import type { AuthContext } from '../../middlewares/auth';
import { AppError } from '../../utils/apiResponse';
import { metaFromRequest } from '../audit/audit.service';
import { auditInTx, isChainWide } from '../students/students.service';
import type { RefundInput, VietQrInput, WebhookInput } from './payments.schema';

const UUID_RE = /^[0-9a-f-]{36}$/i;
type Tx = Prisma.TransactionClient;
function branchScope(ctx: AuthContext, branchId: string) {
  if (isChainWide(ctx)) return;
  if (!ctx.branchId || ctx.branchId !== branchId) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền thao tác tài chính ở chi nhánh này');
}
function canManagePayment(ctx: AuthContext) { return ctx.permissions.has('finance.payment_record'); }
function makeReference() { return `MER${new Date().toISOString().slice(2, 10).replace(/-/g, '')}${randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()}`; }
function qrPayload(input: { refCode: string; amount: Prisma.Decimal }) {
  // EMVCo payload theo chuẩn VietQR: account BIN/account, amount, service code và nội dung reference.
  const merchantAccount = `0010A000000727${env.VIETQR_BANK_BIN}01${env.VIETQR_ACCOUNT_NO.length.toString().padStart(2, '0')}${env.VIETQR_ACCOUNT_NO}0208QRIBFTTA`;
  const additional = `05${input.refCode.length.toString().padStart(2, '0')}${input.refCode}`;
  const amount = input.amount.toFixed(0);
  const fields = [
    '000201', '010212', `38${merchantAccount.length.toString().padStart(2, '0')}${merchantAccount}`,
    '5303704', `54${amount.length.toString().padStart(2, '0')}${amount}`, '5802VN',
    `59${env.VIETQR_ACCOUNT_NAME.length.toString().padStart(2, '0')}${env.VIETQR_ACCOUNT_NAME}`,
    `62${additional.length.toString().padStart(2, '0')}${additional}`,
  ].join('');
  const crcInput = `${fields}6304`;
  let crc = 0xffff;
  for (const char of crcInput) {
    crc ^= char.charCodeAt(0) << 8;
    for (let i = 0; i < 8; i += 1) crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return `${crcInput}${crc.toString(16).toUpperCase().padStart(4, '0')}`;
}
async function paymentScope(ctx: AuthContext, invoiceId: string) {
  const row = await prisma.invoice.findUnique({
    where: { id: invoiceId },
    select: {
      id: true, branchId: true, totalAmount: true, paidAmount: true, status: true,
      enrollment: { select: { student: { select: { userId: true, parentEmail: true, user: { select: { email: true } } } } } },
    },
  });
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy hóa đơn');
  if (isChainWide(ctx)) return row;
  if (canManagePayment(ctx) || ctx.permissions.has('finance.invoice_manage') || ctx.permissions.has('finance.refund_approve')) branchScope(ctx, row.branchId);
  else if (ctx.id !== row.enrollment.student.userId) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền truy cập hóa đơn này');
  return row;
}

export async function createVietQr(ctx: AuthContext, invoiceId: string, input: VietQrInput, req: Request) {
  if (!ctx.permissions.has('finance.view')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem hóa đơn');
  const invoice = await paymentScope(ctx, invoiceId);
  if (invoice.status === 'PAID' || invoice.status === 'CANCELLED' || invoice.status === 'REFUNDED') throw new AppError(409, 'INVOICE_NOT_PAYABLE', 'Hóa đơn không còn khoản cần thanh toán');
  const installment = input.installmentId ? await prisma.invoiceInstallment.findFirst({ where: { id: input.installmentId, invoiceId }, select: { id: true, amount: true, paidAmount: true, status: true } }) : await prisma.invoiceInstallment.findFirst({ where: { invoiceId, status: { notIn: ['PAID', 'CANCELLED', 'REFUNDED'] } }, orderBy: { installmentNo: 'asc' }, select: { id: true, amount: true, paidAmount: true, status: true } });
  if (input.installmentId && !installment) throw new AppError(404, 'INSTALLMENT_NOT_FOUND', 'Không tìm thấy đợt học phí của hóa đơn');
  const amount = installment ? installment.amount.minus(installment.paidAmount) : invoice.totalAmount.minus(invoice.paidAmount);
  if (amount.lte(0)) throw new AppError(409, 'INSTALLMENT_ALREADY_PAID', 'Đợt học phí đã được thanh toán');
  const refCode = makeReference();
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
  const payload = qrPayload({ refCode, amount });
  const payment = await prisma.$transaction(async (tx) => {
    const row = await tx.payment.create({ data: { invoiceId, installmentId: installment?.id ?? null, refCode, method: 'VIETQR', amount, status: 'PENDING', vietqrPayload: payload, expiresAt }, select: { id: true, refCode: true, amount: true, status: true, expiresAt: true } });
    await auditInTx(tx, ctx.id, 'VIETQR_PAYMENT_CREATED', 'Payment', row.id, undefined, { invoiceId, installmentId: installment?.id ?? null, refCode, amount: amount.toString(), expiresAt: expiresAt.toISOString() }, metaFromRequest(req));
    return row;
  });
  const imageUrl = `https://img.vietqr.io/image/${encodeURIComponent(env.VIETQR_BANK_BIN)}-${encodeURIComponent(env.VIETQR_ACCOUNT_NO)}-compact2.png?amount=${encodeURIComponent(amount.toFixed(0))}&addInfo=${encodeURIComponent(refCode)}&accountName=${encodeURIComponent(env.VIETQR_ACCOUNT_NAME)}`;
  return { payment: { ...payment, amount: payment.amount.toString(), expiresAt: payment.expiresAt?.toISOString() ?? null }, qrPayload: payload, imageUrl, sandboxEnabled: Boolean(env.VIETQR_WEBHOOK_SECRET) };
}

function verifySignature(raw: string, signature: string | undefined): boolean {
  if (!env.VIETQR_WEBHOOK_SECRET || !signature || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = createHmac('sha256', env.VIETQR_WEBHOOK_SECRET).update(raw).digest();
  const provided = Buffer.from(signature, 'hex');
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}
function invoiceStatus(paid: Prisma.Decimal, total: Prisma.Decimal) { return paid.gte(total) ? 'PAID' : paid.gt(0) ? 'PARTIAL' : 'UNPAID'; }

async function settlePayment(input: WebhookInput, req: Request, actorId: string | null, raw: unknown) {
  const result = await prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findUnique({ where: { refCode: input.refCode }, select: { id: true, invoiceId: true, installmentId: true, amount: true, status: true, invoice: { select: { branchId: true, totalAmount: true, paidAmount: true, status: true } }, installment: { select: { id: true, amount: true, paidAmount: true, status: true } } } });
    if (!payment) throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Không tìm thấy giao dịch theo mã tham chiếu');
    if (!payment.amount.equals(new Prisma.Decimal(input.amount))) throw new AppError(409, 'PAYMENT_AMOUNT_MISMATCH', 'Số tiền đối soát không khớp giao dịch đang chờ');
    if (payment.status === 'PAID') return { paymentId: payment.id, invoiceId: payment.invoiceId, refCode: input.refCode, status: 'PAID', duplicate: true, invoiceStatus: payment.invoice.status, paidAmount: payment.invoice.paidAmount.toString(), installmentStatus: null, studentUserId: null };
    if (payment.status !== 'PENDING') throw new AppError(409, 'PAYMENT_NOT_PENDING', 'Giao dịch không còn ở trạng thái chờ đối soát');
    const now = input.paidAt ? new Date(input.paidAt) : new Date();
    const claimed = await tx.payment.updateMany({ where: { id: payment.id, status: 'PENDING' }, data: { status: 'PAID', paidAt: now, webhookRaw: raw as Prisma.InputJsonValue } });
    if (claimed.count !== 1) {
      const latest = await tx.payment.findUniqueOrThrow({ where: { id: payment.id }, select: { status: true } });
      if (latest.status === 'PAID') return { paymentId: payment.id, invoiceId: payment.invoiceId, refCode: input.refCode, status: 'PAID', duplicate: true, invoiceStatus: payment.invoice.status, paidAmount: payment.invoice.paidAmount.toString(), installmentStatus: null, studentUserId: null };
      throw new AppError(409, 'PAYMENT_NOT_PENDING', 'Giao dịch không còn ở trạng thái chờ đối soát');
    }
    // Khóa hóa đơn và đợt học phí hiện tại để hai giao dịch chờ đối soát đồng thời không ghi đè số dư.
    await tx.$queryRaw`SELECT id FROM "Invoice" WHERE id = ${payment.invoiceId}::uuid FOR UPDATE`;
    const invoice = await tx.invoice.findUniqueOrThrow({ where: { id: payment.invoiceId }, select: { id: true, totalAmount: true, paidAmount: true } });
    let updatedInstallment = null;
    if (payment.installmentId) {
      await tx.$queryRaw`SELECT id FROM "InvoiceInstallment" WHERE id = ${payment.installmentId}::uuid FOR UPDATE`;
      const installment = await tx.invoiceInstallment.findUnique({ where: { id: payment.installmentId }, select: { id: true, amount: true, paidAmount: true, status: true } });
      if (!installment) throw new AppError(404, 'INSTALLMENT_NOT_FOUND', 'Không tìm thấy đợt học phí của giao dịch');
      if (installment.status === 'PAID' || installment.status === 'CANCELLED' || installment.status === 'REFUNDED') {
        throw new AppError(409, 'INSTALLMENT_NOT_PAYABLE', 'Đợt học phí đã được thanh toán hoặc không còn hiệu lực');
      }
      const newInstPaid = installment.paidAmount.plus(payment.amount);
      if (newInstPaid.gt(installment.amount)) throw new AppError(409, 'PAYMENT_OVERPAYMENT', 'Giao dịch sẽ làm vượt số tiền đợt học phí');
      const instStatus = newInstPaid.gte(installment.amount) ? 'PAID' : newInstPaid.gt(0) ? 'PARTIAL' : 'UNPAID';
      updatedInstallment = await tx.invoiceInstallment.update({ where: { id: payment.installmentId }, data: { paidAmount: newInstPaid, status: instStatus } });
    }
    const newPaid = invoice.paidAmount.plus(payment.amount);
    if (newPaid.gt(invoice.totalAmount)) throw new AppError(409, 'PAYMENT_OVERPAYMENT', 'Giao dịch sẽ làm vượt tổng hóa đơn');
    const status = invoiceStatus(newPaid, invoice.totalAmount);
    await tx.invoice.update({ where: { id: invoice.id }, data: { paidAmount: newPaid, status } });
    if (actorId) await auditInTx(tx, actorId, 'VIETQR_PAYMENT_SETTLED', 'Payment', payment.id, { status: payment.status }, { status: 'PAID', refCode: input.refCode, amount: payment.amount.toString(), invoiceId: payment.invoiceId, invoiceStatus: status }, metaFromRequest(req));
    else await tx.auditLog.create({ data: { action: 'VIETQR_WEBHOOK_SETTLED', entity: 'Payment', entityId: payment.id, afterJson: { status: 'PAID', refCode: input.refCode, amount: payment.amount.toString(), invoiceId: payment.invoiceId, invoiceStatus: status }, ipAddress: req.ip ?? null, userAgent: req.get('user-agent') ?? null } });
    const studentUserId = await tx.invoice.findUnique({ where: { id: payment.invoiceId }, select: { enrollment: { select: { student: { select: { userId: true } } } } } });
    return { paymentId: payment.id, invoiceId: payment.invoiceId, refCode: input.refCode, status: 'PAID', duplicate: false, invoiceStatus: status, paidAmount: newPaid.toString(), installmentStatus: updatedInstallment?.status ?? null, studentUserId: studentUserId?.enrollment.student.userId ?? null };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  if (!result.duplicate && result.studentUserId) emitToUser(result.studentUserId, 'payment:settled', { invoiceId: result.invoiceId, refCode: result.refCode, invoiceStatus: result.invoiceStatus });
  return result;
}

export async function receiveVietQrWebhook(input: WebhookInput, req: Request, signature: string | undefined) {
  const raw = JSON.stringify(input);
  if (!verifySignature(raw, signature)) throw new AppError(401, 'WEBHOOK_SIGNATURE_INVALID', 'Chữ ký webhook không hợp lệ');
  try { return await settlePayment(input, req, null, input); } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2034') throw new AppError(409, 'PAYMENT_CONCURRENT_UPDATE', 'Giao dịch vừa được xử lý đồng thời; hãy gửi lại webhook an toàn');
    throw error;
  }
}
export async function simulateVietQr(ctx: AuthContext, input: WebhookInput, req: Request) {
  if (env.NODE_ENV === 'production' && !env.ENABLE_DEMO_LOGIN) throw new AppError(403, 'DEMO_DISABLED', 'Chức năng giả lập chỉ bật trong môi trường demo');
  if (!canManagePayment(ctx) && !ctx.permissions.has('system.manage')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền giả lập thanh toán');
  const payment = await prisma.payment.findUnique({ where: { refCode: input.refCode }, select: { invoice: { select: { branchId: true } } } });
  if (!payment) throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Không tìm thấy giao dịch');
  branchScope(ctx, payment.invoice.branchId);
  // Simulated sandbox action still passes the same settlement validation/idempotency path.
  return settlePayment(input, req, ctx.id, { ...input, sandbox: true });
}

export async function listOverdueInvoices(ctx: AuthContext) {
  if (!ctx.permissions.has('finance.view')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem công nợ');
  const staff = ctx.permissions.has('system.manage') || isChainWide(ctx) || ctx.permissions.has('finance.payment_record') || ctx.permissions.has('finance.invoice_manage');
  const where: Prisma.InvoiceWhereInput = { status: { in: ['UNPAID', 'PARTIAL', 'OVERDUE'] }, dueDate: { lt: new Date() }, ...(staff ? (isChainWide(ctx) ? {} : { branchId: ctx.branchId ?? undefined }) : { enrollment: { student: { userId: ctx.id } } }) };
  if (staff && !isChainWide(ctx) && !ctx.branchId) throw new AppError(403, 'FORBIDDEN', 'Tài khoản chưa được gán chi nhánh');
  const rows = await prisma.invoice.findMany({ where, orderBy: { dueDate: 'asc' }, take: 200, select: { id: true, invoiceNumber: true, branchId: true, totalAmount: true, paidAmount: true, dueDate: true, enrollment: { select: { student: { select: { studentCode: true, user: { select: { fullName: true } } } }, class: { select: { code: true } } } } } });
  const data = rows.map((row) => ({ id: row.id, invoiceNumber: row.invoiceNumber, branchId: row.branchId, studentName: row.enrollment.student.user.fullName, studentCode: row.enrollment.student.studentCode, classCode: row.enrollment.class.code, totalAmount: row.totalAmount.toString(), paidAmount: row.paidAmount.toString(), outstanding: row.totalAmount.minus(row.paidAmount).toString(), dueDate: row.dueDate.toISOString(), overdueDays: Math.floor((Date.now() - row.dueDate.getTime()) / 86400000) }));
  return { rows: data, totalOutstanding: data.reduce((sum, row) => sum.plus(row.outstanding), new Prisma.Decimal(0)).toString() };
}

export async function listRefundRequests(ctx: AuthContext) {
  if (!ctx.permissions.has('finance.refund_approve') && !ctx.permissions.has('system.manage')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem yêu cầu hoàn tiền');
  const where = isChainWide(ctx) ? {} : { invoice: { branchId: ctx.branchId ?? '' } };
  if (!isChainWide(ctx) && !ctx.branchId) throw new AppError(403, 'FORBIDDEN', 'Tài khoản chưa được gán chi nhánh');
  const rows = await prisma.refundRequest.findMany({
    where, orderBy: [{ status: 'asc' }, { createdAt: 'desc' }], take: 100,
    select: {
      id: true, invoiceId: true, paymentId: true, amount: true, reason: true, status: true,
      requestedById: true, reviewedById: true, reviewNote: true, reviewedAt: true, createdAt: true,
      invoice: { select: { invoiceNumber: true, branchId: true, enrollment: { select: { student: { select: { user: { select: { fullName: true } } } } } } } },
      payment: { select: { refCode: true } },
    },
  });
  return rows.map((row) => ({ ...row, amount: row.amount.toString(), reviewedAt: row.reviewedAt?.toISOString() ?? null, createdAt: row.createdAt.toISOString() }));
}
export async function requestRefund(ctx: AuthContext, invoiceId: string, input: RefundInput, req: Request) {
  if (!ctx.permissions.has('finance.refund_approve') && !canManagePayment(ctx) && !ctx.permissions.has('finance.invoice_manage')) {
    const ownerInvoice = await paymentScope(ctx, invoiceId);
    if (ownerInvoice.enrollment.student.userId !== ctx.id) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền yêu cầu hoàn tiền cho hóa đơn này');
  } else {
    await paymentScope(ctx, invoiceId);
  }
  const request = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Invoice" WHERE id = ${invoiceId}::uuid FOR UPDATE`;
    const lastPayment = await tx.payment.findFirst({ where: { invoiceId, status: 'PAID' }, orderBy: { paidAt: 'desc' }, select: { id: true, amount: true } });
    if (!lastPayment) throw new AppError(409, 'NO_PAID_PAYMENT', 'Hóa đơn chưa có giao dịch đã thanh toán để yêu cầu hoàn tiền');
    const existing = await tx.refundRequest.findMany({ where: { paymentId: lastPayment.id, status: { in: ['PENDING', 'APPROVED'] } }, select: { amount: true } });
    const reserved = existing.reduce((sum, row) => sum.plus(row.amount), new Prisma.Decimal(0));
    const refundable = lastPayment.amount.minus(reserved);
    if (refundable.lte(0)) throw new AppError(409, 'REFUND_ALREADY_REQUESTED', 'Giao dịch này đã có yêu cầu hoàn tiền đang chờ hoặc đã được duyệt');
    const row = await tx.refundRequest.create({ data: { invoiceId, paymentId: lastPayment.id, amount: refundable, reason: input.reason, requestedById: ctx.id }, select: { id: true, invoiceId: true, paymentId: true, amount: true, reason: true, status: true, createdAt: true } });
    await auditInTx(tx, ctx.id, 'REFUND_REQUESTED', 'RefundRequest', row.id, undefined, { invoiceId, paymentId: lastPayment.id, amount: row.amount.toString(), reason: input.reason }, metaFromRequest(req));
    return row;
  });
  return { ...request, amount: request.amount.toString(), createdAt: request.createdAt.toISOString() };
}
export async function reviewRefund(ctx: AuthContext, refundId: string, approved: boolean, note: string | undefined, req: Request) {
  if (!ctx.permissions.has('finance.refund_approve') && !ctx.permissions.has('system.manage')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền duyệt hoàn tiền');
  if (!UUID_RE.test(refundId)) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy yêu cầu hoàn tiền');
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "RefundRequest" WHERE id = ${refundId}::uuid FOR UPDATE`;
    const row = await tx.refundRequest.findUnique({ where: { id: refundId }, select: { id: true, invoiceId: true, paymentId: true, amount: true, reason: true, status: true, invoice: { select: { branchId: true, paidAmount: true, totalAmount: true } }, payment: { select: { id: true, status: true, amount: true } } } });
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy yêu cầu hoàn tiền');
    branchScope(ctx, row.invoice.branchId);
    if (row.status !== 'PENDING') throw new AppError(409, 'REFUND_ALREADY_REVIEWED', 'Yêu cầu hoàn tiền đã được xử lý');
    const now = new Date();
    if (approved) {
      if (!row.payment || row.payment.status !== 'PAID') throw new AppError(409, 'REFUND_PAYMENT_NOT_PAID', 'Giao dịch gốc không còn ở trạng thái đã thanh toán');
      await tx.payment.update({ where: { id: row.payment.id }, data: { status: 'REFUNDED' } });
      const paidAmount = row.invoice.paidAmount.minus(row.amount).clamp(0, row.invoice.totalAmount);
      await tx.invoice.update({ where: { id: row.invoiceId }, data: { paidAmount, status: paidAmount.gt(0) ? 'PARTIAL' : 'REFUNDED' } });
    }
    const updated = await tx.refundRequest.update({ where: { id: refundId }, data: { status: approved ? 'APPROVED' : 'REJECTED', reviewedById: ctx.id, reviewedAt: now, reviewNote: note ?? null }, select: { id: true, invoiceId: true, amount: true, status: true, reviewedAt: true, reviewNote: true } });
    await auditInTx(tx, ctx.id, approved ? 'REFUND_APPROVED' : 'REFUND_REJECTED', 'RefundRequest', refundId, { status: 'PENDING' }, { status: updated.status, invoiceId: row.invoiceId, amount: row.amount.toString(), note: note ?? null }, metaFromRequest(req));
    return { ...updated, amount: updated.amount.toString(), reviewedAt: updated.reviewedAt?.toISOString() ?? null };
  });
}
