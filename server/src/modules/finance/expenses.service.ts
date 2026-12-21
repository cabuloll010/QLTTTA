import { Prisma } from '@prisma/client';
import type { Request } from 'express';
import { prisma } from '../../config/prisma';
import type { AuthContext } from '../../middlewares/auth';
import { AppError } from '../../utils/apiResponse';
import { metaFromRequest } from '../audit/audit.service';
import { auditInTx, isChainWide } from '../students/students.service';
import type { CreateExpenseInput, ExpenseListQuery, ProfitReportQuery, UpdateExpenseInput } from './expenses.schema';

const UUID_RE = /^[0-9a-f-]{36}$/i;
function isChainWideStaff(ctx: AuthContext) { return isChainWide(ctx); }
function canManageExpenses(ctx: AuthContext) { return ctx.permissions.has('finance.expense_manage'); }
function assertBranch(ctx: AuthContext, branchId: string, action = 'truy cập') {
  if (isChainWideStaff(ctx)) return;
  if (!ctx.branchId || ctx.branchId !== branchId) throw new AppError(403, 'FORBIDDEN', `Bạn không có quyền ${action} dữ liệu chi nhánh khác`);
}
function parseDate(value: string): Date {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return new Date(`${value}T00:00:00+07:00`);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new AppError(400, 'VALIDATION_ERROR', 'Ngày không hợp lệ');
  return date;
}
function endOfDate(value: string): Date { return /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T23:59:59.999+07:00`) : parseDate(value); }
function monthKeyOf(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit' }).format(date);
  return parts.slice(0, 7);
}

const expenseSelect = {
  id: true, branchId: true, category: true, title: true, amount: true, expenseDate: true, receiptPath: true, note: true, createdAt: true,
  branch: { select: { id: true, code: true, name: true } },
  createdBy: { select: { id: true, fullName: true, email: true } },
} as const;
function expenseView(row: Prisma.ExpenseGetPayload<{ select: typeof expenseSelect }>) {
  return { ...row, amount: row.amount.toString(), expenseDate: row.expenseDate.toISOString(), createdAt: row.createdAt.toISOString() };
}

export async function listExpenses(ctx: AuthContext, query: ExpenseListQuery) {
  if (!ctx.permissions.has('finance.view') && !canManageExpenses(ctx)) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem chi phí');
  const branchId = isChainWideStaff(ctx) ? query.branchId : ctx.branchId;
  if (!isChainWideStaff(ctx) && !branchId) throw new AppError(403, 'FORBIDDEN', 'Tài khoản chưa được gán chi nhánh');
  if (!isChainWideStaff(ctx) && query.branchId && query.branchId !== ctx.branchId) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem chi phí của chi nhánh khác');
  const where: Prisma.ExpenseWhereInput = {
    ...(branchId ? { branchId } : {}),
    ...(query.category ? { category: query.category } : {}),
    ...(query.from || query.to ? { expenseDate: { ...(query.from ? { gte: parseDate(query.from) } : {}), ...(query.to ? { lte: endOfDate(query.to) } : {}) } } : {}),
    ...(query.q ? { OR: [{ title: { contains: query.q, mode: 'insensitive' } }, { note: { contains: query.q, mode: 'insensitive' } }] } : {}),
  };
  const [rows, total, aggregate] = await prisma.$transaction([
    prisma.expense.findMany({ where, orderBy: [{ expenseDate: 'desc' }, { createdAt: 'desc' }], skip: (query.page - 1) * query.limit, take: query.limit, select: expenseSelect }),
    prisma.expense.count({ where }),
    prisma.expense.aggregate({ where, _sum: { amount: true } }),
  ]);
  return { rows: rows.map(expenseView), total, totalAmount: (aggregate._sum.amount ?? new Prisma.Decimal(0)).toString() };
}

export async function createExpense(ctx: AuthContext, input: CreateExpenseInput, req: Request) {
  if (!canManageExpenses(ctx)) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền quản lý khoản chi');
  const branchId = input.branchId ?? ctx.branchId;
  if (!branchId) throw new AppError(400, 'VALIDATION_ERROR', 'Cần chọn chi nhánh cho khoản chi', [{ field: 'branchId', message: 'Chi nhánh là bắt buộc' }]);
  assertBranch(ctx, branchId, 'tạo khoản chi cho');
  const branch = await prisma.branch.findUnique({ where: { id: branchId }, select: { id: true, isActive: true } });
  if (!branch) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy chi nhánh');
  if (!branch.isActive) throw new AppError(409, 'BRANCH_INACTIVE', 'Chi nhánh đang ngừng hoạt động');
  const expenseDate = parseDate(input.expenseDate);
  return prisma.$transaction(async (tx) => {
    const row = await tx.expense.create({ data: { branchId, category: input.category, title: input.title, amount: new Prisma.Decimal(input.amount), expenseDate, createdById: ctx.id, note: input.note ?? null }, select: expenseSelect });
    await auditInTx(tx, ctx.id, 'EXPENSE_CREATED', 'Expense', row.id, undefined, { branchId, category: row.category, title: row.title, amount: row.amount.toString(), expenseDate: row.expenseDate.toISOString(), note: row.note }, metaFromRequest(req));
    return { expense: expenseView(row) };
  });
}

export async function updateExpense(ctx: AuthContext, expenseId: string, input: UpdateExpenseInput, req: Request) {
  if (!canManageExpenses(ctx)) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền cập nhật khoản chi');
  if (!UUID_RE.test(expenseId)) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy khoản chi');
  return prisma.$transaction(async (tx) => {
    const before = await tx.expense.findUnique({ where: { id: expenseId }, select: expenseSelect });
    if (!before) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy khoản chi');
    assertBranch(ctx, before.branchId, 'cập nhật khoản chi của');
    const updated = await tx.expense.update({
      where: { id: expenseId },
      data: {
        ...(input.category ? { category: input.category } : {}),
        ...(input.title ? { title: input.title } : {}),
        ...(input.amount !== undefined ? { amount: new Prisma.Decimal(input.amount) } : {}),
        ...(input.expenseDate ? { expenseDate: parseDate(input.expenseDate) } : {}),
        ...(input.note !== undefined ? { note: input.note } : {}),
      },
      select: expenseSelect,
    });
    await auditInTx(tx, ctx.id, 'EXPENSE_UPDATED', 'Expense', expenseId, { category: before.category, title: before.title, amount: before.amount.toString(), expenseDate: before.expenseDate.toISOString(), note: before.note }, { category: updated.category, title: updated.title, amount: updated.amount.toString(), expenseDate: updated.expenseDate.toISOString(), note: updated.note }, metaFromRequest(req));
    return { expense: expenseView(updated) };
  });
}

export async function deleteExpense(ctx: AuthContext, expenseId: string, req: Request) {
  if (!canManageExpenses(ctx)) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xóa khoản chi');
  if (!UUID_RE.test(expenseId)) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy khoản chi');
  const before = await prisma.expense.findUnique({ where: { id: expenseId }, select: expenseSelect });
  if (!before) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy khoản chi');
  assertBranch(ctx, before.branchId, 'xóa khoản chi của');
  await prisma.$transaction(async (tx) => {
    await tx.expense.delete({ where: { id: expenseId } });
    await auditInTx(tx, ctx.id, 'EXPENSE_DELETED', 'Expense', expenseId, { branchId: before.branchId, category: before.category, title: before.title, amount: before.amount.toString(), expenseDate: before.expenseDate.toISOString() }, undefined, metaFromRequest(req));
  });
  return { deleted: true, id: expenseId };
}

interface PeriodBucket { key: string; revenue: Prisma.Decimal; collected: Prisma.Decimal; receivable: Prisma.Decimal; expenses: Prisma.Decimal; payroll: Prisma.Decimal; netProfit: Prisma.Decimal; }
function emptyBucket(key: string): PeriodBucket { return { key, revenue: new Prisma.Decimal(0), collected: new Prisma.Decimal(0), receivable: new Prisma.Decimal(0), expenses: new Prisma.Decimal(0), payroll: new Prisma.Decimal(0), netProfit: new Prisma.Decimal(0) }; }
function bucketKey(date: Date, periodType: 'DAY' | 'MONTH'): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
  return periodType === 'DAY' ? parts : parts.slice(0, 7);
}
function dateRange(query: ProfitReportQuery): { from: Date; to: Date } {
  const now = new Date();
  const to = query.to ? endOfDate(query.to) : new Date(`${new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(now)}T23:59:59.999+07:00`);
  const defaultFrom = new Date(to.getTime() - 180 * 24 * 60 * 60 * 1000);
  const from = query.from ? parseDate(query.from) : new Date(`${new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(defaultFrom)}T00:00:00+07:00`);
  return { from, to };
}

/** Báo cáo doanh thu thực thu, công nợ, chi phí, lương và lợi nhuận ròng theo chi nhánh và khóa học. */
export async function profitReport(ctx: AuthContext, query: ProfitReportQuery) {
  if (!ctx.permissions.has('finance.view') && !ctx.permissions.has('finance.export')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem báo cáo lợi nhuận');
  if (!isChainWideStaff(ctx) && !ctx.permissions.has('finance.view') && !ctx.permissions.has('finance.expense_manage')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem báo cáo lợi nhuận');
  const branchId = isChainWideStaff(ctx) ? query.branchId : ctx.branchId;
  if (!isChainWideStaff(ctx) && !branchId) throw new AppError(403, 'FORBIDDEN', 'Tài khoản chưa được gán chi nhánh');
  if (!isChainWideStaff(ctx) && query.branchId && query.branchId !== ctx.branchId) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem báo cáo của chi nhánh khác');
  const { from, to } = dateRange(query);
  const periodType = query.periodType ?? 'MONTH';
  const branchWhere = branchId ? { branchId } : {};
  const [invoices, payments, expenses, payrolls, branches] = await Promise.all([
    prisma.invoice.findMany({ where: { ...branchWhere, status: { not: 'CANCELLED' }, createdAt: { gte: from, lte: to } }, select: { id: true, branchId: true, totalAmount: true, paidAmount: true, discountAmount: true, createdAt: true, enrollment: { select: { class: { select: { courseId: true, course: { select: { id: true, code: true, name: true } } } } } } } }),
    prisma.payment.findMany({ where: { status: 'PAID', paidAt: { gte: from, lte: to }, ...(branchId ? { invoice: { branchId } } : {}) }, select: { amount: true, paidAt: true, invoice: { select: { branchId: true, enrollment: { select: { class: { select: { courseId: true, course: { select: { id: true, code: true, name: true } } } } } } } } } }),
    prisma.expense.findMany({ where: { ...branchWhere, expenseDate: { gte: from, lte: to } }, select: { branchId: true, amount: true, expenseDate: true, category: true } }),
    prisma.payroll.findMany({ where: { ...branchWhere, monthKey: { in: monthKeysBetween(from, to) }, ...(query.includeDraftPayroll ? {} : { status: { in: ['APPROVED', 'PAID'] } }) }, select: { branchId: true, netPay: true, status: true, monthKey: true } }),
    prisma.branch.findMany({ where: branchId ? { id: branchId } : {}, select: { id: true, code: true, name: true } }),
  ]);

  const buckets = new Map<string, PeriodBucket>();
  const branchesMap = new Map<string, { branchId: string; branchCode: string; branchName: string; revenue: Prisma.Decimal; collected: Prisma.Decimal; receivable: Prisma.Decimal; expenses: Prisma.Decimal; payroll: Prisma.Decimal; netProfit: Prisma.Decimal; margin: number }>();
  const coursesMap = new Map<string, { courseId: string; courseCode: string; courseName: string; revenue: Prisma.Decimal; collected: Prisma.Decimal; receivable: Prisma.Decimal; cost: Prisma.Decimal; netProfit: Prisma.Decimal }>();
  const expenseByCategory = new Map<string, Prisma.Decimal>();
  const branchName = new Map(branches.map((b) => [b.id, b]));
  for (const b of branches) branchesMap.set(b.id, { branchId: b.id, branchCode: b.code, branchName: b.name, revenue: new Prisma.Decimal(0), collected: new Prisma.Decimal(0), receivable: new Prisma.Decimal(0), expenses: new Prisma.Decimal(0), payroll: new Prisma.Decimal(0), netProfit: new Prisma.Decimal(0), margin: 0 });
  const bucketOf = (key: string) => { const old = buckets.get(key) ?? emptyBucket(key); buckets.set(key, old); return old; };
  const courseOf = (course: { id: string; code: string; name: string }) => { const old = coursesMap.get(course.id) ?? { courseId: course.id, courseCode: course.code, courseName: course.name, revenue: new Prisma.Decimal(0), collected: new Prisma.Decimal(0), receivable: new Prisma.Decimal(0), cost: new Prisma.Decimal(0), netProfit: new Prisma.Decimal(0) }; coursesMap.set(course.id, old); return old; };

  for (const invoice of invoices) {
    const key = bucketKey(invoice.createdAt, periodType);
    const bucket = bucketOf(key);
    const branch = branchesMap.get(invoice.branchId);
    const course = invoice.enrollment.class.course;
    const outstanding = invoice.totalAmount.minus(invoice.paidAmount);
    const courseRow = courseOf(course);
    // Doanh thu ghi nhận theo học phí sau giảm giá; thực thu/công nợ lấy từ từng hóa đơn trong kỳ.
    bucket.revenue = bucket.revenue.plus(invoice.totalAmount); bucket.receivable = bucket.receivable.plus(outstanding.gt(0) ? outstanding : 0);
    if (branch) { branch.revenue = branch.revenue.plus(invoice.totalAmount); branch.receivable = branch.receivable.plus(outstanding.gt(0) ? outstanding : 0); }
    courseRow.revenue = courseRow.revenue.plus(invoice.totalAmount); courseRow.receivable = courseRow.receivable.plus(outstanding.gt(0) ? outstanding : 0);
  }
  for (const payment of payments) {
    const key = bucketKey(payment.paidAt ?? to, periodType);
    const courseRow = courseOf(payment.invoice.enrollment.class.course);
    bucketOf(key).collected = bucketOf(key).collected.plus(payment.amount);
    const branch = branchesMap.get(payment.invoice.branchId); if (branch) branch.collected = branch.collected.plus(payment.amount);
    courseRow.collected = courseRow.collected.plus(payment.amount);
  }
  for (const expense of expenses) {
    const key = bucketKey(expense.expenseDate, periodType);
    bucketOf(key).expenses = bucketOf(key).expenses.plus(expense.amount);
    const branch = branchesMap.get(expense.branchId); if (branch) branch.expenses = branch.expenses.plus(expense.amount);
    expenseByCategory.set(expense.category, (expenseByCategory.get(expense.category) ?? new Prisma.Decimal(0)).plus(expense.amount));
  }
  for (const payroll of payrolls) {
    const [y, m] = payroll.monthKey.split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1, 15, 12));
    const key = bucketKey(date, periodType);
    bucketOf(key).payroll = bucketOf(key).payroll.plus(payroll.netPay);
    const branch = branchesMap.get(payroll.branchId); if (branch) branch.payroll = branch.payroll.plus(payroll.netPay);
  }
  const timeline = [...buckets.values()].sort((a, b) => a.key.localeCompare(b.key)).map((bucket) => { bucket.netProfit = bucket.revenue.minus(bucket.expenses).minus(bucket.payroll); return { ...bucket, revenue: bucket.revenue.toString(), collected: bucket.collected.toString(), receivable: bucket.receivable.toString(), expenses: bucket.expenses.toString(), payroll: bucket.payroll.toString(), netProfit: bucket.netProfit.toString() }; });
  const branchRows = [...branchesMap.values()].map((row) => { row.netProfit = row.revenue.minus(row.expenses).minus(row.payroll); row.margin = row.revenue.gt(0) ? Math.round(Number(row.netProfit.div(row.revenue).mul(1000))) / 10 : 0; return { ...row, revenue: row.revenue.toString(), collected: row.collected.toString(), receivable: row.receivable.toString(), expenses: row.expenses.toString(), payroll: row.payroll.toString(), netProfit: row.netProfit.toString() }; });
  const totals = timeline.reduce((sum, row) => ({ revenue: sum.revenue.plus(row.revenue), collected: sum.collected.plus(row.collected), receivable: sum.receivable.plus(row.receivable), expenses: sum.expenses.plus(row.expenses), payroll: sum.payroll.plus(row.payroll), netProfit: sum.netProfit.plus(row.netProfit) }), { revenue: new Prisma.Decimal(0), collected: new Prisma.Decimal(0), receivable: new Prisma.Decimal(0), expenses: new Prisma.Decimal(0), payroll: new Prisma.Decimal(0), netProfit: new Prisma.Decimal(0) });
  const allCourseRevenue = [...coursesMap.values()].reduce((sum, row) => sum.plus(row.revenue), new Prisma.Decimal(0));
  const totalCost = totals.expenses.plus(totals.payroll);
  const courseRows = [...coursesMap.values()].map((row) => {
    const ratio = allCourseRevenue.gt(0) ? row.revenue.div(allCourseRevenue) : new Prisma.Decimal(0);
    const cost = totalCost.mul(ratio).toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP);
    return { ...row, cost: cost.toString(), netProfit: row.revenue.minus(cost).toString(), revenue: row.revenue.toString(), collected: row.collected.toString(), receivable: row.receivable.toString() };
  });
  return {
    period: { from: from.toISOString(), to: to.toISOString(), periodType },
    totals: { revenue: totals.revenue.toString(), collected: totals.collected.toString(), receivable: totals.receivable.toString(), expenses: totals.expenses.toString(), payroll: totals.payroll.toString(), netProfit: totals.netProfit.toString() },
    timeline,
    byBranch: branchRows,
    byCourse: courseRows,
    expenseByCategory: [...expenseByCategory.entries()].map(([category, amount]) => ({ category, amount: amount.toString() })),
    notes: { payrollIncludedStatuses: query.includeDraftPayroll ? 'ALL' : 'APPROVED_PAID' },
  };
}

function monthKeysBetween(from: Date, to: Date): string[] {
  const keys: string[] = [];
  const start = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1));
  const end = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), 1));
  while (start <= end && keys.length < 60) {
    keys.push(`${start.getUTCFullYear()}-${String(start.getUTCMonth() + 1).padStart(2, '0')}`);
    start.setUTCMonth(start.getUTCMonth() + 1);
  }
  return keys;
}

export function expenseReportMonthKey(date: Date): string { return monthKeyOf(date); }
