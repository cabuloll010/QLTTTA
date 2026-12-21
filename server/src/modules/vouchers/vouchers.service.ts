import { Prisma, type DiscountType } from '@prisma/client';
import type { Request } from 'express';
import { prisma } from '../../config/prisma';
import type { AuthContext } from '../../middlewares/auth';
import { AppError } from '../../utils/apiResponse';
import { metaFromRequest, type AuditMeta } from '../audit/audit.service';
import type {
  ApplyVoucherInput,
  CreateVoucherInput,
  UpdateVoucherInput,
  VoucherListQuery,
} from './vouchers.schema';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_MONEY = new Prisma.Decimal('1000000000000');
type Tx = Prisma.TransactionClient;

export type VoucherState = 'ACTIVE' | 'INACTIVE' | 'UPCOMING' | 'EXPIRED' | 'EXHAUSTED';

const voucherSelect = {
  id: true,
  code: true,
  name: true,
  branchId: true,
  courseId: true,
  discountType: true,
  discountValue: true,
  minOrderAmount: true,
  maxDiscount: true,
  usageLimit: true,
  usedCount: true,
  startsAt: true,
  endsAt: true,
  isActive: true,
  isCombo: true,
  createdAt: true,
  branch: { select: { id: true, code: true, name: true } },
  course: { select: { id: true, code: true, name: true } },
  _count: { select: { invoices: true } },
} as const;

type VoucherRow = Prisma.VoucherGetPayload<{ select: typeof voucherSelect }>;

interface VoucherConfigSnapshot {
  code: string;
  name: string;
  branchId: string | null;
  courseId: string | null;
  discountType: DiscountType;
  discountValue: string;
  minOrderAmount: string;
  maxDiscount: string | null;
  usageLimit: number;
  usedCount: number;
  startsAt: string;
  endsAt: string;
  isActive: boolean;
  isCombo: boolean;
}

function isChainWide(ctx: AuthContext): boolean {
  return ctx.permissions.has('system.manage');
}

function assertUuid(value: string, message: string): void {
  if (!UUID_RE.test(value)) throw new AppError(404, 'NOT_FOUND', message);
}

function computeVoucherState(row: VoucherRow, now: Date): VoucherState {
  if (!row.isActive) return 'INACTIVE';
  if (now.getTime() < row.startsAt.getTime()) return 'UPCOMING';
  if (now.getTime() > row.endsAt.getTime()) return 'EXPIRED';
  if (row.usedCount >= row.usageLimit) return 'EXHAUSTED';
  return 'ACTIVE';
}

function toVoucherView(row: VoucherRow, now = new Date()) {
  const { _count, discountValue, minOrderAmount, maxDiscount, ...voucher } = row;
  return {
    ...voucher,
    discountValue: discountValue.toString(),
    minOrderAmount: minOrderAmount.toString(),
    maxDiscount: maxDiscount === null ? null : maxDiscount.toString(),
    remainingUses: Math.max(0, row.usageLimit - row.usedCount),
    invoiceCount: _count.invoices,
    state: computeVoucherState(row, now),
  };
}

function snapshot(row: VoucherRow): VoucherConfigSnapshot {
  return {
    code: row.code,
    name: row.name,
    branchId: row.branchId,
    courseId: row.courseId,
    discountType: row.discountType,
    discountValue: row.discountValue.toString(),
    minOrderAmount: row.minOrderAmount.toString(),
    maxDiscount: row.maxDiscount === null ? null : row.maxDiscount.toString(),
    usageLimit: row.usageLimit,
    usedCount: row.usedCount,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    isActive: row.isActive,
    isCombo: row.isCombo,
  };
}

async function auditInTx(
  tx: Tx,
  entry: {
    actorId: string;
    action: string;
    entity: string;
    entityId: string;
    before?: unknown;
    after?: unknown;
  },
  meta: AuditMeta,
): Promise<void> {
  await tx.auditLog.create({
    data: {
      actorId: entry.actorId,
      action: entry.action,
      entity: entry.entity,
      entityId: entry.entityId,
      beforeJson: entry.before === undefined ? undefined : (entry.before as Prisma.InputJsonValue),
      afterJson: entry.after === undefined ? undefined : (entry.after as Prisma.InputJsonValue),
      ipAddress: meta.ipAddress ?? null,
      userAgent: meta.userAgent ?? null,
    },
  });
}

function assertCanManage(ctx: AuthContext, voucher: { branchId: string | null }): void {
  if (isChainWide(ctx)) return;
  if (!ctx.branchId) {
    throw new AppError(403, 'FORBIDDEN', 'Tài khoản chưa được gán chi nhánh');
  }
  if (voucher.branchId !== ctx.branchId) {
    throw new AppError(
      403,
      'FORBIDDEN',
      voucher.branchId === null
        ? 'Chỉ quản trị viên toàn chuỗi được thao tác voucher toàn chuỗi'
        : 'Bạn không có quyền quản lý voucher của chi nhánh khác',
    );
  }
}

function assertCanView(ctx: AuthContext, voucher: { branchId: string | null }): void {
  if (isChainWide(ctx)) return;
  if (!ctx.branchId) {
    throw new AppError(403, 'FORBIDDEN', 'Tài khoản chưa được gán chi nhánh');
  }
  if (voucher.branchId !== null && voucher.branchId !== ctx.branchId) {
    throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem voucher của chi nhánh khác');
  }
}

function assertValidVoucherConfig(config: {
  discountType: DiscountType;
  discountValue: Prisma.Decimal;
  minOrderAmount: Prisma.Decimal;
  maxDiscount: Prisma.Decimal | null;
  startsAt: Date;
  endsAt: Date;
  usageLimit: number;
}): void {
  if (config.discountType === 'PERCENT' && config.discountValue.gt(100)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Giảm giá theo phần trăm không được vượt quá 100%', [
      { field: 'discountValue', message: 'Giá trị phần trăm tối đa là 100' },
    ]);
  }
  if (config.discountValue.lte(0)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Giá trị giảm phải lớn hơn 0', [
      { field: 'discountValue', message: 'Giá trị giảm phải lớn hơn 0' },
    ]);
  }
  if (config.minOrderAmount.lt(0)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Giá trị đơn tối thiểu không được âm', [
      { field: 'minOrderAmount', message: 'Giá trị đơn tối thiểu không được âm' },
    ]);
  }
  if (config.maxDiscount !== null && config.maxDiscount.lte(0)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Mức giảm tối đa phải lớn hơn 0', [
      { field: 'maxDiscount', message: 'Mức giảm tối đa phải lớn hơn 0' },
    ]);
  }
  if (Number.isNaN(config.startsAt.getTime()) || Number.isNaN(config.endsAt.getTime())) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Thời gian hiệu lực không hợp lệ', [
      { field: 'startsAt', message: 'Thời gian hiệu lực không hợp lệ' },
    ]);
  }
  if (config.startsAt.getTime() >= config.endsAt.getTime()) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Thời gian kết thúc phải sau thời gian bắt đầu', [
      { field: 'endsAt', message: 'Thời gian kết thúc phải sau thời gian bắt đầu' },
    ]);
  }
  if (!Number.isInteger(config.usageLimit) || config.usageLimit < 1) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Tổng lượt dùng tối thiểu là 1', [
      { field: 'usageLimit', message: 'Tổng lượt dùng tối thiểu là 1' },
    ]);
  }
}

async function assertBranchExists(tx: Tx, branchId: string): Promise<void> {
  if (!UUID_RE.test(branchId)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Mã chi nhánh không hợp lệ', [
      { field: 'branchId', message: 'Mã chi nhánh không hợp lệ' },
    ]);
  }
  const branch = await tx.branch.findUnique({ where: { id: branchId }, select: { id: true } });
  if (!branch) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy chi nhánh');
}

async function assertCourseExists(tx: Tx, courseId: string): Promise<void> {
  if (!UUID_RE.test(courseId)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Mã khóa học không hợp lệ', [
      { field: 'courseId', message: 'Mã khóa học không hợp lệ' },
    ]);
  }
  const course = await tx.course.findUnique({ where: { id: courseId }, select: { id: true } });
  if (!course) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy khóa học');
}

function normalizeMoney(value: number | string | Prisma.Decimal, field = 'subtotal'): Prisma.Decimal {
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Giá trị tiền không hợp lệ', [
      { field, message: 'Giá trị tiền phải lớn hơn 0' },
    ]);
  }
  const rounded = new Prisma.Decimal(numeric).toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP);
  if (rounded.lte(0)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Giá trị tiền không hợp lệ', [
      { field, message: 'Giá trị tiền phải lớn hơn 0' },
    ]);
  }
  if (rounded.gt(MAX_MONEY)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Giá trị tiền vượt mức cho phép', [
      { field, message: 'Giá trị tiền vượt mức cho phép' },
    ]);
  }
  return rounded;
}

/** Giá trị giảm giá được máy chủ tự tính và làm tròn VNĐ (half-up), không bao giờ tin client. */
export function computeVoucherPricing(
  voucher: { discountType: DiscountType; discountValue: Prisma.Decimal; maxDiscount: Prisma.Decimal | null },
  subtotalInput: number | string | Prisma.Decimal,
) {
  const subtotal = normalizeMoney(subtotalInput, 'subtotal');
  const raw =
    voucher.discountType === 'PERCENT'
      ? subtotal.mul(voucher.discountValue).div(100)
      : voucher.discountValue;
  let discount = raw.toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP);
  if (voucher.maxDiscount !== null) {
    const cap = voucher.maxDiscount.toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP);
    if (discount.gt(cap)) discount = cap;
  }
  if (discount.gt(subtotal)) discount = subtotal;
  if (discount.lt(0)) discount = new Prisma.Decimal(0);
  const finalAmount = subtotal.minus(discount);
  return {
    subtotal: subtotal.toFixed(0),
    discountAmount: discount.toFixed(0),
    finalAmount: finalAmount.toFixed(0),
  };
}

function assertVoucherApplicable(
  voucher: {
    isActive: boolean;
    startsAt: Date;
    endsAt: Date;
    branchId: string | null;
    courseId: string | null;
    minOrderAmount: Prisma.Decimal;
    usedCount: number;
    usageLimit: number;
    code: string;
  },
  subtotal: Prisma.Decimal,
  input: { branchId?: string | null; courseId?: string | null },
  now: Date,
): void {
  if (!voucher.isActive) {
    throw new AppError(400, 'VOUCHER_INACTIVE', 'Mã ưu đãi đang tạm ngừng áp dụng');
  }
  if (now.getTime() < voucher.startsAt.getTime()) {
    throw new AppError(400, 'VOUCHER_NOT_STARTED', 'Mã ưu đãi chưa đến thời gian áp dụng');
  }
  if (now.getTime() > voucher.endsAt.getTime()) {
    throw new AppError(400, 'VOUCHER_EXPIRED', 'Mã ưu đãi đã hết hạn');
  }
  if (voucher.branchId !== null && input.branchId !== voucher.branchId) {
    throw new AppError(400, 'VOUCHER_BRANCH_MISMATCH', 'Mã ưu đãi không áp dụng cho chi nhánh này');
  }
  if (voucher.courseId !== null && input.courseId !== voucher.courseId) {
    throw new AppError(400, 'VOUCHER_COURSE_MISMATCH', 'Mã ưu đãi không áp dụng cho khóa học này');
  }
  if (subtotal.lt(voucher.minOrderAmount)) {
    throw new AppError(
      400,
      'VOUCHER_MIN_ORDER_NOT_MET',
      `Đơn hàng tối thiểu để áp dụng mã là ${Number(voucher.minOrderAmount.toString()).toLocaleString('vi-VN')}₫`,
    );
  }
  if (voucher.usedCount >= voucher.usageLimit) {
    throw new AppError(409, 'VOUCHER_USAGE_LIMIT_REACHED', 'Mã ưu đãi đã hết lượt sử dụng');
  }
}

function voucherSummary(row: {
  id: string;
  code: string;
  name: string;
  discountType: DiscountType;
  discountValue: Prisma.Decimal;
  minOrderAmount: Prisma.Decimal;
  maxDiscount: Prisma.Decimal | null;
  isCombo: boolean;
  branchId: string | null;
  courseId: string | null;
  usageLimit: number;
  usedCount: number;
  endsAt: Date;
}) {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    discountType: row.discountType,
    discountValue: row.discountValue.toString(),
    minOrderAmount: row.minOrderAmount.toString(),
    maxDiscount: row.maxDiscount === null ? null : row.maxDiscount.toString(),
    isCombo: row.isCombo,
    branchId: row.branchId,
    courseId: row.courseId,
    usageLimit: row.usageLimit,
    usedCount: row.usedCount,
    endsAt: row.endsAt.toISOString(),
  };
}

function normalizeApplyBranch(
  ctx: AuthContext,
  input: ApplyVoucherInput,
): { branchId: string | null; courseId: string | null } {
  const chain = isChainWide(ctx);
  if (!chain) {
    if (!ctx.branchId) throw new AppError(403, 'FORBIDDEN', 'Tài khoản chưa được gán chi nhánh');
    if (input.branchId && input.branchId !== ctx.branchId) {
      throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền áp dụng mã cho chi nhánh khác');
    }
  }
  return {
    branchId: input.branchId ?? (chain ? null : ctx.branchId),
    courseId: input.courseId ?? null,
  };
}

export interface VoucherApplyResult {
  voucher: ReturnType<typeof voucherSummary>;
  subtotal: string;
  discountAmount: string;
  finalAmount: string;
  remainingUses: number;
}

/**
 * Hàm dùng chung cho mọi luồng tiêu voucher (endpoint redeem hiện tại và hóa đơn/ghi danh sau này).
 * Bắt buộc gọi bên trong prisma.$transaction của caller; lượt dùng được trừ nguyên tử bằng
 * updateMany có điều kiện usedCount < usageLimit nên hai request đồng thời không thể cùng thành công.
 */
export async function applyVoucherInTx(
  tx: Tx,
  input: { code: string; subtotal: number | string | Prisma.Decimal; branchId?: string | null; courseId?: string | null },
  now = new Date(),
): Promise<VoucherApplyResult> {
  const code = input.code.trim().toUpperCase();
  const voucher = await tx.voucher.findUnique({ where: { code }, select: voucherSelect });
  if (!voucher) throw new AppError(404, 'VOUCHER_NOT_FOUND', 'Mã ưu đãi không tồn tại');

  const subtotal = normalizeMoney(input.subtotal, 'subtotal');
  assertVoucherApplicable(voucher, subtotal, input, now);
  const pricing = computeVoucherPricing(voucher, subtotal);

  const updated = await tx.voucher.updateMany({
    where: {
      id: voucher.id,
      isActive: true,
      startsAt: { lte: now },
      endsAt: { gte: now },
      usedCount: { lt: voucher.usageLimit },
    },
    data: { usedCount: { increment: 1 } },
  });
  if (updated.count === 0) {
    throw new AppError(409, 'VOUCHER_USAGE_LIMIT_REACHED', 'Mã ưu đãi đã hết lượt sử dụng');
  }

  const nextUsedCount = voucher.usedCount + 1;
  return {
    voucher: voucherSummary({ ...voucher, usedCount: nextUsedCount }),
    ...pricing,
    remainingUses: Math.max(0, voucher.usageLimit - nextUsedCount),
  };
}

export async function listVouchers(ctx: AuthContext, query: VoucherListQuery) {
  const chain = isChainWide(ctx);
  if (!chain && !ctx.branchId) {
    throw new AppError(403, 'FORBIDDEN', 'Tài khoản chưa được gán chi nhánh');
  }
  if (!chain && query.branchId && query.branchId !== ctx.branchId) {
    throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem voucher của chi nhánh khác');
  }

  const and: Prisma.VoucherWhereInput[] = [];
  if (chain) {
    if (query.branchId) and.push({ branchId: query.branchId });
  } else if (query.branchId) {
    and.push({ branchId: ctx.branchId as string });
  } else {
    and.push({ OR: [{ branchId: ctx.branchId as string }, { branchId: null }] });
  }
  if (query.courseId) and.push({ courseId: query.courseId });
  if (query.discountType) and.push({ discountType: query.discountType });
  if (query.isCombo !== undefined) and.push({ isCombo: query.isCombo });
  if (query.q) {
    and.push({
      OR: [
        { code: { contains: query.q, mode: 'insensitive' } },
        { name: { contains: query.q, mode: 'insensitive' } },
      ],
    });
  }
  const where: Prisma.VoucherWhereInput = and.length > 0 ? { AND: and } : {};

  const orderBy: Prisma.VoucherOrderByWithRelationInput[] =
    query.sortBy === 'code'
      ? [{ code: query.sortOrder }, { id: 'asc' }]
      : [{ [query.sortBy]: query.sortOrder }, { id: 'desc' }];

  const rows = await prisma.voucher.findMany({ where, orderBy, select: voucherSelect });
  const now = new Date();
  let views = rows.map((row) => toVoucherView(row, now));
  if (query.state) views = views.filter((row) => row.state === query.state);

  const total = views.length;
  const start = (query.page - 1) * query.limit;
  const paged = views.slice(start, start + query.limit);
  return { vouchers: paged, total };
}

export async function getVoucher(ctx: AuthContext, voucherId: string) {
  assertUuid(voucherId, 'Không tìm thấy voucher');
  const row = await prisma.voucher.findUnique({ where: { id: voucherId }, select: voucherSelect });
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy voucher');
  assertCanView(ctx, row);
  return toVoucherView(row);
}

export async function listVoucherOptions(ctx: AuthContext) {
  const chain = isChainWide(ctx);
  if (!chain && !ctx.branchId) {
    throw new AppError(403, 'FORBIDDEN', 'Tài khoản chưa được gán chi nhánh');
  }
  const [branches, courses] = await Promise.all([
    prisma.branch.findMany({
      where: chain ? { isActive: true } : { isActive: true, id: ctx.branchId as string },
      orderBy: { code: 'asc' },
      select: { id: true, code: true, name: true },
    }),
    prisma.course.findMany({
      orderBy: [{ track: 'asc' }, { code: 'asc' }],
      select: { id: true, code: true, name: true, isActive: true },
    }),
  ]);
  return { branches, courses, isChainWide: chain, defaultBranchId: ctx.branchId };
}

export async function createVoucher(ctx: AuthContext, input: CreateVoucherInput, req: Request) {
  const meta = metaFromRequest(req);
  const chain = isChainWide(ctx);

  let branchId: string | null;
  if (chain) {
    branchId = input.branchId ?? null;
  } else {
    if (!ctx.branchId) throw new AppError(403, 'FORBIDDEN', 'Tài khoản chưa được gán chi nhánh');
    if (input.branchId === null) {
      throw new AppError(403, 'FORBIDDEN', 'Chỉ quản trị viên toàn chuỗi được tạo voucher toàn chuỗi');
    }
    if (input.branchId !== undefined && input.branchId !== ctx.branchId) {
      throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền tạo voucher cho chi nhánh khác');
    }
    branchId = ctx.branchId;
  }

  const discountValue = new Prisma.Decimal(input.discountValue);
  const minOrderAmount = new Prisma.Decimal(input.minOrderAmount);
  const maxDiscount = input.maxDiscount === undefined || input.maxDiscount === null ? null : new Prisma.Decimal(input.maxDiscount);
  const startsAt = new Date(input.startsAt);
  const endsAt = new Date(input.endsAt);
  assertValidVoucherConfig({
    discountType: input.discountType,
    discountValue,
    minOrderAmount,
    maxDiscount,
    startsAt,
    endsAt,
    usageLimit: input.usageLimit,
  });

  try {
    const created = await prisma.$transaction(async (tx) => {
      if (branchId !== null) await assertBranchExists(tx, branchId);
      if (input.courseId) await assertCourseExists(tx, input.courseId);

      const row = await tx.voucher.create({
        data: {
          code: input.code,
          name: input.name,
          branchId,
          courseId: input.courseId ?? null,
          discountType: input.discountType,
          discountValue,
          minOrderAmount,
          maxDiscount,
          usageLimit: input.usageLimit,
          startsAt,
          endsAt,
          isActive: input.isActive ?? true,
          isCombo: input.isCombo ?? false,
        },
        select: voucherSelect,
      });
      await auditInTx(
        tx,
        {
          actorId: ctx.id,
          action: 'VOUCHER_CREATED',
          entity: 'Voucher',
          entityId: row.id,
          after: snapshot(row),
        },
        meta,
      );
      return row;
    });
    return toVoucherView(created);
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
      throw new AppError(409, 'VOUCHER_CODE_EXISTS', 'Mã ưu đãi đã tồn tại');
    }
    throw error;
  }
}

export async function updateVoucher(
  ctx: AuthContext,
  voucherId: string,
  input: UpdateVoucherInput,
  req: Request,
) {
  assertUuid(voucherId, 'Không tìm thấy voucher');
  const meta = metaFromRequest(req);
  const chain = isChainWide(ctx);

  return prisma.$transaction(async (tx) => {
    const current = await tx.voucher.findUnique({ where: { id: voucherId }, select: voucherSelect });
    if (!current) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy voucher');
    assertCanManage(ctx, current);

    if (input.branchId !== undefined) {
      if (!chain) {
        if (input.branchId !== ctx.branchId) {
          throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền đổi chi nhánh hoặc tạo voucher toàn chuỗi');
        }
      } else if (input.branchId !== current.branchId) {
        if (input.branchId !== null) await assertBranchExists(tx, input.branchId);
      }
    }
    if (input.courseId !== undefined && input.courseId !== null && input.courseId !== current.courseId) {
      await assertCourseExists(tx, input.courseId);
    }

    const nextDiscountType = input.discountType ?? current.discountType;
    const nextDiscountValue =
      input.discountValue !== undefined ? new Prisma.Decimal(input.discountValue) : current.discountValue;
    const nextMinOrderAmount =
      input.minOrderAmount !== undefined ? new Prisma.Decimal(input.minOrderAmount) : current.minOrderAmount;
    const nextMaxDiscount =
      input.maxDiscount !== undefined
        ? input.maxDiscount === null
          ? null
          : new Prisma.Decimal(input.maxDiscount)
        : current.maxDiscount;
    const nextStartsAt = input.startsAt !== undefined ? new Date(input.startsAt) : current.startsAt;
    const nextEndsAt = input.endsAt !== undefined ? new Date(input.endsAt) : current.endsAt;
    const nextUsageLimit = input.usageLimit ?? current.usageLimit;

    assertValidVoucherConfig({
      discountType: nextDiscountType,
      discountValue: nextDiscountValue,
      minOrderAmount: nextMinOrderAmount,
      maxDiscount: nextMaxDiscount,
      startsAt: nextStartsAt,
      endsAt: nextEndsAt,
      usageLimit: nextUsageLimit,
    });
    if (nextUsageLimit < current.usedCount) {
      throw new AppError(
        409,
        'VOUCHER_USAGE_LIMIT_BELOW_USED',
        `Không thể giảm tổng lượt dùng xuống dưới số lượt đã sử dụng (${current.usedCount})`,
      );
    }

    const data: Prisma.VoucherUpdateInput = {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.discountType !== undefined ? { discountType: input.discountType } : {}),
      ...(input.discountValue !== undefined ? { discountValue: nextDiscountValue } : {}),
      ...(input.minOrderAmount !== undefined ? { minOrderAmount: nextMinOrderAmount } : {}),
      ...(input.maxDiscount !== undefined ? { maxDiscount: nextMaxDiscount } : {}),
      ...(input.usageLimit !== undefined ? { usageLimit: nextUsageLimit } : {}),
      ...(input.startsAt !== undefined ? { startsAt: nextStartsAt } : {}),
      ...(input.endsAt !== undefined ? { endsAt: nextEndsAt } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      ...(input.isCombo !== undefined ? { isCombo: input.isCombo } : {}),
    };
    if (input.branchId !== undefined && input.branchId !== current.branchId) {
      data.branch = input.branchId ? { connect: { id: input.branchId } } : { disconnect: true };
    }
    if (input.courseId !== undefined && input.courseId !== current.courseId) {
      data.course = input.courseId ? { connect: { id: input.courseId } } : { disconnect: true };
    }

    const updated = await tx.voucher.update({ where: { id: voucherId }, data, select: voucherSelect });
    await auditInTx(
      tx,
      {
        actorId: ctx.id,
        action: 'VOUCHER_UPDATED',
        entity: 'Voucher',
        entityId: voucherId,
        before: snapshot(current),
        after: snapshot(updated),
      },
      meta,
    );
    return toVoucherView(updated);
  });
}

export async function deleteVoucher(ctx: AuthContext, voucherId: string, req: Request) {
  assertUuid(voucherId, 'Không tìm thấy voucher');
  const meta = metaFromRequest(req);
  return prisma.$transaction(async (tx) => {
    const current = await tx.voucher.findUnique({
      where: { id: voucherId },
      select: voucherSelect,
    });
    if (!current) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy voucher');
    assertCanManage(ctx, current);
    if (current._count.invoices > 0) {
      throw new AppError(
        409,
        'VOUCHER_IN_USE',
        'Voucher đã được gắn với hóa đơn nên không thể xóa. Hãy tắt trạng thái kích hoạt thay thế.',
      );
    }
    await tx.voucher.delete({ where: { id: voucherId } });
    await auditInTx(
      tx,
      {
        actorId: ctx.id,
        action: 'VOUCHER_DELETED',
        entity: 'Voucher',
        entityId: voucherId,
        before: snapshot(current),
      },
      meta,
    );
    return { deleted: true, id: voucherId, code: current.code };
  });
}

export async function validateVoucher(ctx: AuthContext, input: ApplyVoucherInput) {
  const scope = normalizeApplyBranch(ctx, input);
  return prisma.$transaction(async (tx) => {
    const code = input.code.trim().toUpperCase();
    const voucher = await tx.voucher.findUnique({ where: { code }, select: voucherSelect });
    if (!voucher) throw new AppError(404, 'VOUCHER_NOT_FOUND', 'Mã ưu đãi không tồn tại');

    const subtotal = normalizeMoney(input.subtotal, 'subtotal');
    assertVoucherApplicable(voucher, subtotal, scope, new Date());
    const pricing = computeVoucherPricing(voucher, subtotal);

    return {
      voucher: voucherSummary(voucher),
      ...pricing,
      remainingUses: Math.max(0, voucher.usageLimit - voucher.usedCount),
    };
  });
}

export async function redeemVoucher(ctx: AuthContext, input: ApplyVoucherInput, req: Request) {
  const meta = metaFromRequest(req);
  const scope = normalizeApplyBranch(ctx, input);
  return prisma.$transaction(async (tx) => {
    const result = await applyVoucherInTx(
      tx,
      { code: input.code, subtotal: input.subtotal, branchId: scope.branchId, courseId: scope.courseId },
      new Date(),
    );
    const newUsedCount = result.voucher.usageLimit - result.remainingUses;
    await auditInTx(
      tx,
      {
        actorId: ctx.id,
        action: 'VOUCHER_REDEEMED',
        entity: 'Voucher',
        entityId: result.voucher.id,
        before: { usedCount: newUsedCount - 1 },
        after: {
          usedCount: newUsedCount,
          code: result.voucher.code,
          subtotal: result.subtotal,
          discountAmount: result.discountAmount,
          finalAmount: result.finalAmount,
          branchId: scope.branchId,
          courseId: scope.courseId,
        },
      },
      meta,
    );
    return result;
  });
}
