import { randomUUID } from 'node:crypto';
import type { Request } from 'express';
import { prisma } from '../../config/prisma';
import { env } from '../../config/env';
import type { AuthContext } from '../../middlewares/auth';
import { AppError } from '../../utils/apiResponse';
import { requestAiJson } from '../../utils/aiClient';
import { metaFromRequest } from '../audit/audit.service';
import { isChainWide } from '../students/students.service';
import type { VerifiedUpload } from '../../middlewares/upload';
import { attendanceOcrResponseSchema, receiptOcrResponseSchema } from './ai.schema';

function assertOcrPermission(ctx: AuthContext) {
  if (!ctx.permissions.has('ai.ocr') && !ctx.permissions.has('system.manage')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền dùng OCR');
}
function assertBranchScope(ctx: AuthContext, branchId: string) {
  if (isChainWide(ctx)) return;
  if (!ctx.branchId || ctx.branchId !== branchId) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xử lý dữ liệu ngoài chi nhánh của mình');
}
function imageData(file: VerifiedUpload) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.mimeType)) throw new AppError(400, 'INVALID_FILE_TYPE', 'OCR chỉ nhận ảnh PNG, JPG hoặc WEBP');
  return `data:${file.mimeType};base64,${file.buffer.toString('base64')}`;
}
async function saveImage(file: VerifiedUpload) {
  const { persistUpload } = await import('../../middlewares/upload');
  return persistUpload('submissions', file, randomUUID());
}

export async function ocrPaymentReceipt(ctx: AuthContext, paymentId: string, file: VerifiedUpload, req: Request) {
  assertOcrPermission(ctx);
  const payment = await prisma.payment.findUnique({ where: { id: paymentId }, select: { id: true, refCode: true, amount: true, status: true, receiptImgUrl: true, invoice: { select: { branchId: true, invoiceNumber: true } } } });
  if (!payment) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy giao dịch cần đối chiếu');
  assertBranchScope(ctx, payment.invoice.branchId);
  if (!env.isAiConfigured || !env.AI_BASE_URL || !env.AI_API_KEY) throw new AppError(503, 'AI_UNAVAILABLE', 'OCR chưa được cấu hình; chưa lưu hoặc xác nhận dữ liệu nào');
  const dataUrl = imageData(file);
  const fallback = { amount: null, transactionRef: null, paidAt: null, accountName: null, accountNumber: null, bankName: null, confidence: 0, notes: ['Không thể đọc biên lai chắc chắn; kế toán cần kiểm tra thủ công.'] };
  const result = await requestAiJson({
    feature: 'OCR',
    userId: ctx.id,
    timeoutMs: 25000,
    system: 'Bạn trích xuất thông tin từ ảnh biên lai chuyển khoản. Chỉ đọc thông tin nhìn thấy, tuyệt đối không suy đoán giá trị bị che/mờ. Trả JSON: amount số tiền VND hoặc null, transactionRef, paidAt, accountName, accountNumber, bankName, confidence 0..1, notes. Đây là kết quả nháp cần người kiểm tra, không xác nhận thanh toán.',
    prompt: `Đọc biên lai cho giao dịch tham chiếu ${payment.refCode}, số tiền dự kiến ${Number(payment.amount)} VND, hóa đơn ${payment.invoice.invoiceNumber}. Chỉ trích xuất trường nhìn thấy được.`,
    imageData: [{ dataUrl, detail: 'high' }],
    fallback,
    schema: receiptOcrResponseSchema,
  });
  const stored = { status: 'DRAFT', modelGenerated: result.ok, generatedAt: new Date().toISOString(), extracted: result.data, expected: { refCode: payment.refCode, amount: Number(payment.amount), invoiceNumber: payment.invoice.invoiceNumber }, note: 'Kết quả OCR chỉ để tham khảo; không làm thay đổi trạng thái thanh toán. Kế toán phải đối chiếu thủ công.' };
  const receiptPath = await saveImage(file);
  const updated = await prisma.payment.update({ where: { id: payment.id }, data: { receiptImgUrl: receiptPath, ocrExtracted: stored }, select: { id: true, refCode: true, amount: true, status: true, receiptImgUrl: true, ocrExtracted: true } });
  await prisma.auditLog.create({ data: { actorId: ctx.id, action: 'AI_PAYMENT_RECEIPT_OCR_DRAFTED', entity: 'Payment', entityId: payment.id, beforeJson: { status: payment.status, receiptAttached: Boolean(payment.receiptImgUrl) }, afterJson: { status: payment.status, ocrDraft: true, modelGenerated: result.ok, amount: result.data.amount, confidence: result.data.confidence }, ...metaFromRequest(req) } });
  return { payment: { ...updated, amount: updated.amount.toString() }, draft: stored, reviewRequired: true };
}

export async function ocrAttendanceSheet(ctx: AuthContext, file: VerifiedUpload, req: Request) {
  assertOcrPermission(ctx);
  if (!ctx.permissions.has('attendance.manage') && !ctx.permissions.has('system.manage')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xử lý phiếu điểm danh');
  const dataUrl = imageData(file);
  const fallback = { sessionDate: null, className: null, students: [] as Array<{ studentCode: string | null; fullName: string; status: 'UNCLEAR'; confidence: number }>, notes: ['Không thể đọc phiếu chắc chắn; giáo vụ cần kiểm tra thủ công.'] };
  const result = await requestAiJson({ feature: 'OCR', userId: ctx.id, timeoutMs: 25000, system: 'Đọc phiếu điểm danh giấy từ ảnh. Chỉ chép thông tin nhìn rõ, không suy đoán mã học viên. Trả JSON gồm sessionDate, className, students: studentCode/fullName/status (PRESENT, LATE, ABSENT, UNCLEAR)/confidence, notes. Đây là bản nháp, tuyệt đối không tự ghi điểm danh vào hệ thống.', prompt: 'Trích xuất danh sách điểm danh trong ảnh phiếu giấy.', imageData: [{ dataUrl, detail: 'high' }], fallback, schema: attendanceOcrResponseSchema });
  const storedPath = await saveImage(file);
  await prisma.auditLog.create({ data: { actorId: ctx.id, action: 'AI_ATTENDANCE_OCR_DRAFTED', entity: 'AttendanceSheetDraft', entityId: null, afterJson: { storagePath: storedPath, modelGenerated: result.ok, studentCount: result.data.students.length, requiresManualReview: true }, ...metaFromRequest(req) } });
  return { draft: { status: 'DRAFT', modelGenerated: result.ok, generatedAt: new Date().toISOString(), storagePath: storedPath, extracted: result.data, note: 'Kết quả OCR không ghi điểm danh. Giáo vụ cần kiểm tra từng học viên và nhập thủ công.' }, reviewRequired: true };
}
