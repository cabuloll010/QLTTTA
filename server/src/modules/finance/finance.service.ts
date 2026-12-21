import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium, type Browser } from 'playwright';
import { Prisma } from '@prisma/client';
import type { Request } from 'express';
import { prisma } from '../../config/prisma';
import { env } from '../../config/env';
import type { AuthContext } from '../../middlewares/auth';
import { AppError } from '../../utils/apiResponse';
import { logger } from '../../config/logger';
import { sendMail } from '../../utils/mailer';
import { metaFromRequest } from '../audit/audit.service';
import { auditInTx, isChainWide } from '../students/students.service';
import type { CreateInvoiceInput, InvoiceListQuery, ReceiptEmailInput } from './finance.schema';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Tx = Prisma.TransactionClient;

let browserPromise: Promise<Browser> | null = null;
function chromiumExecutablePath(): string | undefined {
  if (process.env.PLAYWRIGHT_CHROMIUM_PATH) return process.env.PLAYWRIGHT_CHROMIUM_PATH;
  const bundled = chromium.executablePath();
  if (bundled && existsSync(bundled)) return bundled;
  if (process.platform === 'linux' && existsSync('/usr/bin/google-chrome')) return '/usr/bin/google-chrome';
  return undefined;
}
const browser = () => {
  if (!browserPromise) {
    const executablePath = chromiumExecutablePath();
    browserPromise = chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) }).catch((error) => {
      browserPromise = null;
      throw error;
    });
  }
  return browserPromise;
};

function assertUuid(value: string, message: string): void {
  if (!UUID_RE.test(value)) throw new AppError(404, 'NOT_FOUND', message);
}
function isP2002(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
}
function canManageInvoices(ctx: AuthContext): boolean {
  return ctx.permissions.has('finance.invoice_manage');
}
function isFinanceStaff(ctx: AuthContext): boolean {
  return isChainWide(ctx) || ctx.permissions.has('finance.invoice_manage') || ctx.permissions.has('finance.payment_record') || ctx.permissions.has('finance.expense_manage') || ctx.permissions.has('finance.refund_approve');
}
function assertBranchScope(ctx: AuthContext, branchId: string, action = 'truy cập'): void {
  if (isChainWide(ctx)) return;
  if (!ctx.branchId) throw new AppError(403, 'FORBIDDEN', 'Tài khoản chưa được gán chi nhánh');
  if (ctx.branchId !== branchId) throw new AppError(403, 'FORBIDDEN', `Bạn không có quyền ${action} dữ liệu của chi nhánh khác`);
}

const invoiceSelect = {
  id: true, invoiceNumber: true, branchId: true, enrollmentId: true, voucherId: true,
  subtotal: true, discountAmount: true, totalAmount: true, paidAmount: true, dueDate: true,
  status: true, pdfPath: true, note: true, createdAt: true, updatedAt: true,
  branch: { select: { id: true, code: true, name: true, address: true, phone: true, email: true } },
  enrollment: {
    select: {
      id: true, status: true, finalTuition: true, enrolledAt: true,
      student: { select: { id: true, studentCode: true, parentName: true, parentPhone: true, parentEmail: true, user: { select: { id: true, fullName: true, email: true, phone: true, branchId: true } } } },
      class: { select: { id: true, code: true, name: true, startDate: true, endDate: true, course: { select: { id: true, code: true, name: true, totalSessions: true } } } },
    },
  },
  installments: { orderBy: { installmentNo: 'asc' as const }, select: { id: true, installmentNo: true, amount: true, paidAmount: true, dueDate: true, status: true } },
  payments: { orderBy: { createdAt: 'desc' as const }, select: { id: true, refCode: true, method: true, amount: true, status: true, paidAt: true, createdAt: true } },
} as const;

type InvoiceRow = Prisma.InvoiceGetPayload<{ select: typeof invoiceSelect }>;

function invoiceView(row: InvoiceRow) {
  const outstanding = row.totalAmount.minus(row.paidAmount);
  return {
    id: row.id,
    invoiceNumber: row.invoiceNumber,
    branchId: row.branchId,
    enrollmentId: row.enrollmentId,
    voucherId: row.voucherId,
    subtotal: row.subtotal.toString(),
    discountAmount: row.discountAmount.toString(),
    totalAmount: row.totalAmount.toString(),
    paidAmount: row.paidAmount.toString(),
    outstanding: outstanding.toString(),
    dueDate: row.dueDate.toISOString(),
    status: row.status,
    pdfAvailable: Boolean(row.pdfPath),
    note: row.note,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    branch: row.branch,
    enrollment: {
      id: row.enrollment.id,
      status: row.enrollment.status,
      enrolledAt: row.enrollment.enrolledAt.toISOString(),
      student: {
        id: row.enrollment.student.id,
        studentCode: row.enrollment.student.studentCode,
        fullName: row.enrollment.student.user.fullName,
        email: row.enrollment.student.user.email,
        phone: row.enrollment.student.user.phone,
        parentName: row.enrollment.student.parentName,
        parentEmail: row.enrollment.student.parentEmail,
      },
      class: {
        id: row.enrollment.class.id,
        code: row.enrollment.class.code,
        name: row.enrollment.class.name,
        startDate: row.enrollment.class.startDate.toISOString(),
        endDate: row.enrollment.class.endDate.toISOString(),
        course: row.enrollment.class.course,
      },
    },
    installments: row.installments.map((item) => ({
      ...item,
      amount: item.amount.toString(),
      paidAmount: item.paidAmount.toString(),
      dueDate: item.dueDate.toISOString(),
    })),
    payments: row.payments.map((item) => ({
      ...item,
      amount: item.amount.toString(),
      paidAt: item.paidAt?.toISOString() ?? null,
      createdAt: item.createdAt.toISOString(),
    })),
  };
}

async function invoiceForAccess(id: string): Promise<InvoiceRow> {
  assertUuid(id, 'Không tìm thấy hóa đơn');
  const row = await prisma.invoice.findUnique({ where: { id }, select: invoiceSelect });
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy hóa đơn');
  return row;
}
function assertInvoiceScope(ctx: AuthContext, row: InvoiceRow, action = 'truy cập'): void {
  if (isChainWide(ctx)) return;
  if (row.enrollment.student.user.id === ctx.id) return;
  if (isFinanceStaff(ctx) && ctx.branchId && ctx.branchId === row.branchId) return;
  throw new AppError(403, 'FORBIDDEN', `Bạn không có quyền ${action} hóa đơn này`);
}

export async function listInvoices(ctx: AuthContext, query: InvoiceListQuery) {
  if (!ctx.permissions.has('finance.view')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem hóa đơn');
  const staff = isFinanceStaff(ctx);
  if (staff && !isChainWide(ctx)) {
    if (!ctx.branchId) throw new AppError(403, 'FORBIDDEN', 'Tài khoản chưa được gán chi nhánh');
    if (query.branchId && query.branchId !== ctx.branchId) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem hóa đơn của chi nhánh khác');
  }
  if (!staff) {
    const profile = await prisma.studentProfile.findUnique({ where: { userId: ctx.id }, select: { id: true } });
    if (!profile) return { rows: [], total: 0 };
  }
  const branchId = isChainWide(ctx) ? query.branchId : ctx.branchId;
  const where: Prisma.InvoiceWhereInput = {
    ...(staff ? {} : { enrollment: { student: { userId: ctx.id } } }),
    ...(query.status ? { status: query.status } : {}),
    ...(staff && branchId ? { branchId } : {}),
    ...(query.q && staff ? {
      OR: [
        { invoiceNumber: { contains: query.q, mode: 'insensitive' } },
        { enrollment: { student: { studentCode: { contains: query.q, mode: 'insensitive' } } } },
        { enrollment: { student: { user: { fullName: { contains: query.q, mode: 'insensitive' } } } } },
        { enrollment: { class: { code: { contains: query.q, mode: 'insensitive' } } } },
      ],
    } : {}),
  };
  const [rows, total] = await prisma.$transaction([
    prisma.invoice.findMany({ where, orderBy: [{ [query.sortBy]: query.sortOrder }, { id: 'desc' }], skip: (query.page - 1) * query.limit, take: query.limit, select: invoiceSelect }),
    prisma.invoice.count({ where }),
  ]);
  return { rows: rows.map(invoiceView), total };
}

export async function listInvoiceOptions(ctx: AuthContext) {
  if (!canManageInvoices(ctx)) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền lập hóa đơn');
  const branchId = isChainWide(ctx) ? null : ctx.branchId;
  if (!isChainWide(ctx) && !branchId) throw new AppError(403, 'FORBIDDEN', 'Tài khoản chưa được gán chi nhánh');
  const rows = await prisma.enrollment.findMany({
    where: {
      status: { in: ['ACTIVE', 'RESERVED', 'COMPLETED'] },
      invoices: { none: { status: { not: 'CANCELLED' } } },
      ...(branchId ? { class: { branchId } } : {}),
    },
    orderBy: [{ enrolledAt: 'desc' }],
    take: 200,
    select: {
      id: true, finalTuition: true, enrolledAt: true,
      student: { select: { studentCode: true, user: { select: { fullName: true } } } },
      class: { select: { code: true, name: true, branchId: true, branch: { select: { name: true } }, course: { select: { name: true } } } },
    },
  });
  return { isChainWide: isChainWide(ctx), defaultBranchId: ctx.branchId, enrollments: rows.map((row) => ({ id: row.id, finalTuition: row.finalTuition.toString(), enrolledAt: row.enrolledAt.toISOString(), studentName: row.student.user.fullName, studentCode: row.student.studentCode, classCode: row.class.code, className: row.class.name, branchId: row.class.branchId, branchName: row.class.branch.name, courseName: row.class.course.name })) };
}

export async function getInvoice(ctx: AuthContext, id: string) {
  if (!ctx.permissions.has('finance.view')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem hóa đơn');
  const row = await invoiceForAccess(id);
  if (ctx.permissions.has('system.manage')) return invoiceView(row);
  if (isFinanceStaff(ctx)) {
    assertBranchScope(ctx, row.branchId);
    return invoiceView(row);
  }
  if (row.enrollment.student.user.id !== ctx.id) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền truy cập hóa đơn này');
  return invoiceView(row);
}

function nextInvoiceNumber(): string {
  return `HD${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`;
}

function splitInstallments(total: Prisma.Decimal, count: number, firstDueDate: Date, intervalDays: number): Array<{ installmentNo: number; amount: Prisma.Decimal; dueDate: Date }> {
  const totalVnd = total.toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP);
  const base = totalVnd.div(count).floor();
  const remainder = totalVnd.minus(base.mul(count));
  const rows: Array<{ installmentNo: number; amount: Prisma.Decimal; dueDate: Date }> = [];
  for (let i = 0; i < count; i += 1) {
    const extra = i === count - 1 ? remainder : new Prisma.Decimal(0);
    const dueDate = new Date(firstDueDate.getTime() + i * intervalDays * 24 * 60 * 60 * 1000);
    rows.push({ installmentNo: i + 1, amount: base.plus(extra), dueDate });
  }
  return rows;
}

/** Tạo hóa đơn cho một ghi danh chưa có hóa đơn hiệu lực, đồng thời chia đợt trả góp. */
export async function createInvoice(ctx: AuthContext, input: CreateInvoiceInput, req: Request) {
  if (!canManageInvoices(ctx)) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền lập hóa đơn');
  const meta = metaFromRequest(req);
  try {
    return await prisma.$transaction(async (tx) => {
      const enrollment = await tx.enrollment.findUnique({
        where: { id: input.enrollmentId },
        select: {
          id: true, tuitionBase: true, discountAmount: true, finalTuition: true, status: true,
          class: { select: { branchId: true } },
          invoices: { where: { status: { not: 'CANCELLED' } }, select: { id: true } },
        },
      });
      if (!enrollment) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy ghi danh');
      assertBranchScope(ctx, enrollment.class.branchId, 'lập hóa đơn cho');
      if (enrollment.invoices.length > 0) throw new AppError(409, 'INVOICE_EXISTS', 'Ghi danh đã có hóa đơn hiệu lực');
      const total = enrollment.finalTuition;
      if (total.lte(0)) throw new AppError(409, 'INVALID_TUITION', 'Học phí ghi danh không hợp lệ để lập hóa đơn');
      const firstDueDate = input.firstDueDate ? new Date(input.firstDueDate) : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      if (Number.isNaN(firstDueDate.getTime())) throw new AppError(400, 'VALIDATION_ERROR', 'Ngày đến hạn không hợp lệ');
      const parts = splitInstallments(total, input.installmentCount, firstDueDate, input.intervalDays);
      const created = await tx.invoice.create({
        data: {
          invoiceNumber: nextInvoiceNumber(),
          branchId: enrollment.class.branchId,
          enrollmentId: enrollment.id,
          subtotal: enrollment.tuitionBase,
          discountAmount: enrollment.discountAmount,
          totalAmount: total,
          dueDate: parts[0].dueDate,
          status: 'UNPAID',
          note: input.note ?? 'Hóa đơn học phí',
          installments: { create: parts.map((part) => ({ installmentNo: part.installmentNo, amount: part.amount, dueDate: part.dueDate, status: 'UNPAID' })) },
        },
        select: { id: true, invoiceNumber: true },
      });
      await auditInTx(tx, ctx.id, 'INVOICE_CREATED', 'Invoice', created.id, undefined, {
        invoiceNumber: created.invoiceNumber, enrollmentId: enrollment.id, branchId: enrollment.class.branchId,
        totalAmount: total.toString(), installmentCount: parts.length,
        installments: parts.map((part) => ({ no: part.installmentNo, amount: part.amount.toString(), dueDate: part.dueDate.toISOString() })),
      }, meta);
      const row = await tx.invoice.findUniqueOrThrow({ where: { id: created.id }, select: invoiceSelect });
      return { invoice: invoiceView(row) };
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (isP2002(error)) throw new AppError(409, 'INVOICE_EXISTS', 'Ghi danh đã có hóa đơn hiệu lực');
    throw error;
  }
}

/** Đặt/đổi kế hoạch trả góp khi hóa đơn chưa có đợt nào được thanh toán. */
export async function setInstallmentPlan(ctx: AuthContext, invoiceId: string, input: { installmentCount: number; firstDueDate?: string; intervalDays: number }, req: Request) {
  if (!canManageInvoices(ctx)) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền chia đợt học phí');
  assertUuid(invoiceId, 'Không tìm thấy hóa đơn');
  const meta = metaFromRequest(req);
  return prisma.$transaction(async (tx) => {
    const invoice = await tx.invoice.findUnique({
      where: { id: invoiceId },
      select: { id: true, branchId: true, totalAmount: true, paidAmount: true, status: true, installments: { select: { id: true, paidAmount: true } }, payments: { where: { status: 'PAID' }, select: { id: true } } },
    });
    if (!invoice) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy hóa đơn');
    assertBranchScope(ctx, invoice.branchId, 'chia đợt cho');
    if (invoice.status === 'CANCELLED' || invoice.status === 'REFUNDED') throw new AppError(409, 'INVOICE_NOT_EDITABLE', 'Hóa đơn đã hủy hoặc hoàn tiền, không thể đổi kế hoạch trả góp');
    if (invoice.payments.length > 0 || invoice.installments.some((item) => item.paidAmount.gt(0)) || invoice.paidAmount.gt(0)) {
      throw new AppError(409, 'INVOICE_HAS_PAYMENT', 'Hóa đơn đã ghi nhận thanh toán, không thể chia lại đợt');
    }
    const firstDueDate = input.firstDueDate ? new Date(input.firstDueDate) : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    if (Number.isNaN(firstDueDate.getTime())) throw new AppError(400, 'VALIDATION_ERROR', 'Ngày đến hạn không hợp lệ');
    const parts = splitInstallments(invoice.totalAmount, input.installmentCount, firstDueDate, input.intervalDays);
    const before = invoice.installments.length;
    await tx.invoiceInstallment.deleteMany({ where: { invoiceId } });
    await tx.invoiceInstallment.createMany({
      data: parts.map((part) => ({ invoiceId, installmentNo: part.installmentNo, amount: part.amount, dueDate: part.dueDate, status: 'UNPAID' })),
    });
    await tx.invoice.update({ where: { id: invoiceId }, data: { dueDate: parts[0].dueDate, status: 'UNPAID' } });
    await auditInTx(tx, ctx.id, 'INVOICE_INSTALLMENTS_SET', 'Invoice', invoiceId, { installmentCount: before }, {
      installmentCount: parts.length,
      total: parts.reduce((sum, part) => sum.plus(part.amount), new Prisma.Decimal(0)).toString(),
      installments: parts.map((part) => ({ no: part.installmentNo, amount: part.amount.toString(), dueDate: part.dueDate.toISOString() })),
    }, meta);
    const row = await tx.invoice.findUniqueOrThrow({ where: { id: invoiceId }, select: invoiceSelect });
    return { invoice: invoiceView(row) };
  });
}

function vnd(value: Prisma.Decimal | number | string): string {
  return `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 }).format(Number(value))}₫`;
}
function dateVi(value: Date): string {
  return new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' }).format(value);
}
function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char);
}
const STATUS_VI: Record<string, string> = {
  UNPAID: 'Chưa thanh toán', PARTIAL: 'Thanh toán một phần', PAID: 'Đã thanh toán',
  OVERDUE: 'Quá hạn', CANCELLED: 'Đã hủy', REFUNDED: 'Đã hoàn tiền',
};

async function renderInvoicePdf(row: InvoiceRow): Promise<{ bytes: Buffer; hash: string }> {
  const fontDir = path.dirname(require.resolve('@fontsource/be-vietnam-pro/package.json'));
  const fontRegular = path.resolve(fontDir, 'files/be-vietnam-pro-vietnamese-400-normal.woff2');
  const fontSemibold = path.resolve(fontDir, 'files/be-vietnam-pro-vietnamese-600-normal.woff2');
  const studentName = escapeHtml(row.enrollment.student.user.fullName);
  const studentCode = escapeHtml(row.enrollment.student.studentCode);
  const classLabel = escapeHtml(`${row.enrollment.class.code} — ${row.enrollment.class.name}`);
  const courseName = escapeHtml(row.enrollment.class.course.name);
  const installmentRows = row.installments.map((item) => `<tr><td>Đợt ${item.installmentNo}</td><td class="num">${dateVi(item.dueDate)}</td><td class="num">${vnd(item.amount)}</td><td class="num">${vnd(item.paidAmount)}</td><td>${STATUS_VI[item.status] ?? item.status}</td></tr>`).join('');
  const html = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><style>
    @font-face{font-family:BeVietnam;src:url(${pathToFileURL(fontRegular).href}) format('woff2');font-weight:400}
    @font-face{font-family:BeVietnam;src:url(${pathToFileURL(fontSemibold).href}) format('woff2');font-weight:600}
    @page{size:A4;margin:14mm}*{box-sizing:border-box}body{margin:0;color:#0f172a;font-family:BeVietnam,Arial,sans-serif;font-size:12px;line-height:1.5}
    .head{display:flex;justify-content:space-between;border-bottom:2px solid #1e3a8a;padding-bottom:10px;margin-bottom:18px}.brand{font-size:19px;color:#1e3a8a;font-weight:600;letter-spacing:-.02em}.sub{color:#475569;font-size:11px;margin-top:3px}
    .doc{text-align:right}.doc-title{font-size:21px;font-weight:600;color:#0f172a}.mono{font-family:monospace}.meta{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:16px}.box{border:1px solid #e2e8f0;border-radius:8px;padding:10px 12px}.label{font-size:10px;text-transform:uppercase;letter-spacing:.06em;color:#475569;font-weight:600;margin-bottom:5px}
    table{width:100%;border-collapse:collapse;margin-top:10px}th,td{border:1px solid #e2e8f0;padding:7px 9px;text-align:left;vertical-align:top}th{background:#f8fafc;font-size:10px;text-transform:uppercase;letter-spacing:.04em;color:#475569}td.num,th.num{text-align:right;font-variant-numeric:tabular-nums}.total{display:flex;justify-content:flex-end;margin-top:14px}.summary{width:280px;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden}.line{display:flex;justify-content:space-between;padding:7px 11px;border-bottom:1px solid #e2e8f0}.line:last-child{border-bottom:0}.line.grand{background:#f8fafc;font-weight:600;font-size:14px;color:#1e3a8a}.note{margin-top:16px;color:#475569;font-size:11px}.sign{display:flex;justify-content:space-between;margin-top:38px;font-size:11px;color:#475569}.sign div{width:42%;text-align:center}.stamp{height:52px}
    </style></head><body>
    <div class="head"><div><div class="brand">MERIDIAN ENGLISH</div><div class="sub">Trung tâm Anh ngữ đa chi nhánh · ${escapeHtml(row.branch.name)}<br/>${escapeHtml(row.branch.address)} · ${escapeHtml(row.branch.phone)}</div></div><div class="doc"><div class="doc-title">HÓA ĐƠN HỌC PHÍ</div><div class="sub mono">${escapeHtml(row.invoiceNumber)}</div><div class="sub">Ngày lập: ${dateVi(row.createdAt)}</div></div></div>
    <div class="meta"><div class="box"><div class="label">Học viên</div><div style="font-weight:600">${studentName}</div><div>Mã học viên: <span class="mono">${studentCode}</span></div><div>Lớp: ${classLabel}</div><div>Khóa học: ${courseName}</div></div><div class="box"><div class="label">Tình trạng thanh toán</div><div style="font-weight:600">${STATUS_VI[row.status] ?? row.status}</div><div>Hạn thanh toán: ${dateVi(row.dueDate)}</div><div>Đã thu: <b class="num">${vnd(row.paidAmount)}</b></div><div>Còn lại: <b class="num">${vnd(row.totalAmount.minus(row.paidAmount))}</b></div></div></div>
    <table><thead><tr><th>Khoản mục</th><th class="num">Số tiền</th></tr></thead><tbody><tr><td>Học phí khóa học ${courseName}</td><td class="num">${vnd(row.subtotal)}</td></tr><tr><td>Giảm giá / học bổng</td><td class="num">-${vnd(row.discountAmount)}</td></tr></tbody></table>
    <div class="total"><div class="summary"><div class="line"><span>Tạm tính</span><span class="num">${vnd(row.subtotal)}</span></div><div class="line"><span>Giảm giá</span><span class="num">-${vnd(row.discountAmount)}</span></div><div class="line grand"><span>Tổng phải thu</span><span class="num">${vnd(row.totalAmount)}</span></div></div></div>
    <div class="label" style="margin-top:18px">Kế hoạch trả góp</div>
    <table><thead><tr><th>Đợt</th><th class="num">Đến hạn</th><th class="num">Số tiền</th><th class="num">Đã thu</th><th>Trạng thái</th></tr></thead><tbody>${installmentRows || '<tr><td colspan="5">Chưa chia đợt</td></tr>'}</tbody></table>
    <p class="note">${escapeHtml(row.note ?? '')} Vui lòng giữ lại hóa đơn để đối chiếu khi đóng học phí các đợt tiếp theo.</p>
    <div class="sign"><div>Người nộp tiền<br/><span class="stamp"></span></div><div>Meridian English<br/>Kế toán xác nhận<br/><span class="stamp"></span></div></div>
    </body></html>`;
  const instance = await browser();
  const page = await instance.newPage({ viewport: { width: 794, height: 1123 }, deviceScaleFactor: 1 });
  try {
    await page.setContent(html, { waitUntil: 'networkidle' });
    await page.evaluate(async () => { await document.fonts.ready; });
    const bytes = await page.pdf({ format: 'A4', printBackground: true, preferCSSPageSize: true });
    return { bytes, hash: createHash('sha256').update(bytes).digest('hex') };
  } finally {
    await page.close();
  }
}

async function ensureInvoicePdf(row: InvoiceRow): Promise<{ bytes: Buffer; hash: string; relativePath: string }> {
  const pdf = await renderInvoicePdf(row);
  const outputDir = path.resolve(env.uploadDir, 'invoices');
  await fs.mkdir(outputDir, { recursive: true, mode: 0o750 });
  const fileName = `${row.invoiceNumber}-${pdf.hash.slice(0, 8)}.pdf`;
  const fullPath = path.join(outputDir, fileName);
  await fs.writeFile(fullPath, pdf.bytes, { mode: 0o640, flag: 'wx' }).catch(async (error: unknown) => {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'EEXIST') return;
    throw error;
  });
  return { bytes: pdf.bytes, hash: pdf.hash, relativePath: path.relative(path.resolve(env.uploadDir), fullPath).split(path.sep).join('/') };
}

export async function generateInvoicePdf(ctx: AuthContext, invoiceId: string) {
  if (!ctx.permissions.has('finance.invoice_manage') && !ctx.permissions.has('finance.view')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xuất hóa đơn');
  const row = await invoiceForAccess(invoiceId);
  if (ctx.permissions.has('system.manage')) {
    // Full-chain finance access.
  } else if (isFinanceStaff(ctx)) {
    assertBranchScope(ctx, row.branchId);
  } else if (row.enrollment.student.user.id !== ctx.id) {
    throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền tải hóa đơn này');
  }
  const pdf = await ensureInvoicePdf(row);
  if (row.pdfPath !== pdf.relativePath) {
    await prisma.invoice.update({ where: { id: row.id }, data: { pdfPath: pdf.relativePath } });
  }
  return { ...pdf, fileName: `hoa-don-${row.invoiceNumber}.pdf` };
}

export async function sendInvoiceReceipt(ctx: AuthContext, invoiceId: string, input: ReceiptEmailInput, req: Request) {
  if (!canManageInvoices(ctx)) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền gửi hóa đơn qua email');
  const row = await invoiceForAccess(invoiceId);
  assertBranchScope(ctx, row.branchId, 'gửi hóa đơn cho');
  const to = input.email ?? row.enrollment.student.parentEmail ?? row.enrollment.student.user.email;
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) throw new AppError(400, 'VALIDATION_ERROR', 'Không có địa chỉ email hợp lệ để gửi hóa đơn');
  const pdf = await ensureInvoicePdf(row);
  if (row.pdfPath !== pdf.relativePath) await prisma.invoice.update({ where: { id: row.id }, data: { pdfPath: pdf.relativePath } });
  const sent = await sendMail({
    to,
    subject: `Hóa đơn học phí ${row.invoiceNumber} — Meridian English`,
    text: `Xin chào ${row.enrollment.student.parentName ?? row.enrollment.student.user.fullName},\nHóa đơn ${row.invoiceNumber} của học viên ${row.enrollment.student.user.fullName} có tổng phải thu ${vnd(row.totalAmount)}. Vui lòng xem tệp PDF đính kèm.\nTrân trọng,\nMeridian English`,
    html: `<p>Xin chào ${escapeHtml(row.enrollment.student.parentName ?? row.enrollment.student.user.fullName)},</p><p>Hóa đơn <b>${escapeHtml(row.invoiceNumber)}</b> của học viên ${escapeHtml(row.enrollment.student.user.fullName)} có tổng phải thu <b>${vnd(row.totalAmount)}</b>. Vui lòng xem tệp PDF đính kèm.</p><p>Trân trọng,<br/>Meridian English</p>`,
    attachments: [{ filename: `hoa-don-${row.invoiceNumber}.pdf`, content: pdf.bytes, contentType: 'application/pdf' }],
  });
  if (!sent) logger.info('Hóa đơn PDF đã tạo nhưng chưa gửi được email (SMTP chưa cấu hình hoặc lỗi kết nối)', { invoiceId: row.id });
  await prisma.$transaction(async (tx) => {
    await auditInTx(tx, ctx.id, 'INVOICE_EMAIL_SENT', 'Invoice', row.id, undefined, { invoiceNumber: row.invoiceNumber, to, sent, smtpConfigured: env.isSmtpConfigured, pdfHash: pdf.hash }, metaFromRequest(req));
  });
  return { sent, to, smtpConfigured: env.isSmtpConfigured, invoiceNumber: row.invoiceNumber, pdfAvailable: true };
}

export async function closeFinanceBrowser(): Promise<void> {
  if (browserPromise) {
    const instance = await browserPromise.catch(() => null);
    browserPromise = null;
    await instance?.close().catch(() => undefined);
  }
}
