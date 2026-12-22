import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import type { Request } from 'express';
import { prisma } from '../../config/prisma';
import type { AuthContext } from '../../middlewares/auth';
import { AppError } from '../../utils/apiResponse';
import { metaFromRequest } from '../audit/audit.service';
import { auditInTx, isChainWide } from '../students/students.service';
import type { PayrollAdjustInput, PayrollListQuery, TeachingLogGenerateInput, TeachingLogUpdateInput } from './payroll.schema';

type Tx = Prisma.TransactionClient;
function monthRange(monthKey: string): { start: Date; end: Date } {
  const [y, m] = monthKey.split('-').map(Number);
  return { start: new Date(Date.UTC(y, m - 1, 1, 0, 0, 0)), end: new Date(Date.UTC(y, m, 1, 0, 0, 0)) };
}
function monthKeyOf(date: Date): string { return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`; }
function hoursBetween(start: string, end: string): Prisma.Decimal {
  const [sh, sm] = start.split(':').map(Number); const [eh, em] = end.split(':').map(Number);
  const minutes = Math.max(0, (eh * 60 + em) - (sh * 60 + sm));
  return new Prisma.Decimal(minutes).div(60).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}
function assertBranch(ctx: AuthContext, branchId: string, action = 'truy cập') {
  if (isChainWide(ctx)) return;
  if (!ctx.branchId || ctx.branchId !== branchId) throw new AppError(403, 'FORBIDDEN', `Bạn không có quyền ${action} dữ liệu lương của chi nhánh khác`);
}
function canManage(ctx: AuthContext) { return ctx.permissions.has('payroll.manage'); }
function canApprove(ctx: AuthContext) { return ctx.permissions.has('payroll.approve') || ctx.permissions.has('payroll.manage'); }
function parseMonth(monthKey?: string): string { return monthKey && /^\d{4}-(0[1-9]|1[0-2])$/.test(monthKey) ? monthKey : monthKeyOf(new Date()); }

const logSelect = {
  id: true, teacherId: true, sessionId: true, role: true, hours: true, rate: true, amount: true, monthKey: true, approved: true, createdAt: true,
  teacher: { select: { id: true, teacherCode: true, user: { select: { id: true, fullName: true, email: true } } } },
  session: { select: { id: true, sessionNumber: true, sessionDate: true, startTime: true, endTime: true, status: true, class: { select: { id: true, code: true, name: true, branchId: true, branch: { select: { id: true, name: true } } } } } },
} as const;
const payrollSelect = {
  id: true, branchId: true, teacherId: true, monthKey: true, totalHours: true, baseSalary: true, bonus: true, deduction: true, netPay: true, status: true, approvedById: true, approvedAt: true, note: true, createdAt: true,
  branch: { select: { id: true, code: true, name: true } },
  teacher: { select: { id: true, teacherCode: true, specialization: true, hourlyRate: true, user: { select: { id: true, fullName: true, email: true } } } },
  approvedBy: { select: { id: true, fullName: true } },
} as const;

function logView(row: Prisma.TeachingLogGetPayload<{ select: typeof logSelect }>) {
  return { ...row, hours: row.hours.toString(), rate: row.rate.toString(), amount: row.amount.toString(), createdAt: row.createdAt.toISOString(), session: { ...row.session, sessionDate: row.session.sessionDate.toISOString() } };
}
function payrollView(row: Prisma.PayrollGetPayload<{ select: typeof payrollSelect }>) {
  return { ...row, totalHours: row.totalHours.toString(), baseSalary: row.baseSalary.toString(), bonus: row.bonus.toString(), deduction: row.deduction.toString(), netPay: row.netPay.toString(), approvedAt: row.approvedAt?.toISOString() ?? null, createdAt: row.createdAt.toISOString() };
}

export async function listTeachingLogs(ctx: AuthContext, query: PayrollListQuery) {
  if (!canManage(ctx) && !ctx.permissions.has('payroll.view_own') && !ctx.permissions.has('payroll.approve')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem công giảng dạy');
  const monthKey = parseMonth(query.monthKey);
  const ownOnly = !canManage(ctx) && !ctx.permissions.has('payroll.approve') && ctx.permissions.has('payroll.view_own');
  const teacher = ownOnly ? await prisma.teacherProfile.findUnique({ where: { userId: ctx.id }, select: { id: true } }) : null;
  if (ownOnly && !teacher) return { rows: [], total: 0 };
  const branchId = isChainWide(ctx) ? query.branchId : ctx.branchId;
  if (!ownOnly && !isChainWide(ctx) && !branchId) throw new AppError(403, 'FORBIDDEN', 'Tài khoản chưa được gán chi nhánh');
  const where: Prisma.TeachingLogWhereInput = {
    monthKey,
    ...(ownOnly && teacher ? { teacherId: teacher.id } : {}),
    ...(branchId ? { session: { class: { branchId } } } : {}),
    ...(query.q ? { OR: [{ teacher: { user: { fullName: { contains: query.q, mode: 'insensitive' } } } }, { session: { class: { code: { contains: query.q, mode: 'insensitive' } } } }] } : {}),
  };
  const [rows, total] = await prisma.$transaction([
    prisma.teachingLog.findMany({ where, orderBy: [{ session: { sessionDate: 'desc' } }, { createdAt: 'desc' }], skip: (query.page - 1) * query.limit, take: query.limit, select: logSelect }),
    prisma.teachingLog.count({ where }),
  ]);
  return { rows: rows.map(logView), total };
}

/** Tổng hợp giờ dạy từ ClassSession hoàn thành (chính / dạy thay / trợ giảng) vào TeachingLog theo tháng. */
export async function generateTeachingLogs(ctx: AuthContext, input: TeachingLogGenerateInput, req: Request) {
  if (!canManage(ctx)) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền chấm công giờ dạy');
  const range = monthRange(input.monthKey);
  const meta = metaFromRequest(req);
  const sessions = await prisma.classSession.findMany({
    where: { sessionDate: { gte: range.start, lt: range.end }, status: 'COMPLETED', ...(isChainWide(ctx) ? (input.branchId ? { class: { branchId: input.branchId } } : {}) : { class: { branchId: ctx.branchId ?? '' } }) },
    select: { id: true, sessionDate: true, startTime: true, endTime: true, teacherId: true, teacher: { select: { hourlyRate: true } }, class: { select: { branchId: true, mainTeacherId: true, assistantTeacherId: true } } },
  });
  if (!isChainWide(ctx) && !ctx.branchId) throw new AppError(403, 'FORBIDDEN', 'Tài khoản chưa được gán chi nhánh');
  for (const session of sessions) assertBranch(ctx, session.class.branchId, 'chấm công cho');
  const created: Array<{ id: string; teacherId: string; sessionId: string; role: 'MAIN' | 'SUBSTITUTE' | 'ASSISTANT' }> = [];
  await prisma.$transaction(async (tx) => {
    for (const session of sessions) {
      const mainRole: 'MAIN' | 'SUBSTITUTE' = session.teacherId === session.class.mainTeacherId ? 'MAIN' : 'SUBSTITUTE';
      const roles: Array<{ teacherId: string; role: 'MAIN' | 'SUBSTITUTE' | 'ASSISTANT'; rate: Prisma.Decimal }> = [{ teacherId: session.teacherId, role: mainRole, rate: session.teacher.hourlyRate }];
      if (session.class.assistantTeacherId && session.class.assistantTeacherId !== session.teacherId) {
        const assistant = await tx.teacherProfile.findUnique({ where: { id: session.class.assistantTeacherId }, select: { hourlyRate: true } });
        if (assistant) roles.push({ teacherId: session.class.assistantTeacherId, role: 'ASSISTANT', rate: assistant.hourlyRate });
      }
      const hours = hoursBetween(session.startTime, session.endTime);
      for (const item of roles) {
        const existing = await tx.teachingLog.findUnique({ where: { teacherId_sessionId_role: { teacherId: item.teacherId, sessionId: session.id, role: item.role } }, select: { id: true, approved: true } });
        if (existing?.approved) continue;
        const log = await tx.teachingLog.upsert({
          where: { teacherId_sessionId_role: { teacherId: item.teacherId, sessionId: session.id, role: item.role } },
          create: { teacherId: item.teacherId, sessionId: session.id, role: item.role, hours, rate: item.rate, amount: hours.mul(item.rate), monthKey: input.monthKey, approved: false },
          update: { hours, rate: item.rate, amount: hours.mul(item.rate), monthKey: input.monthKey },
          select: { id: true, teacherId: true, sessionId: true, role: true },
        });
        created.push({ ...log });
      }
    }
    await auditInTx(tx, ctx.id, 'TEACHING_LOGS_GENERATED', 'TeachingLog', input.monthKey, undefined, { monthKey: input.monthKey, branchId: input.branchId ?? ctx.branchId, sessionCount: sessions.length, logCount: created.length }, meta);
  });
  return { monthKey: input.monthKey, generated: created.length, sessionCount: sessions.length };
}

export async function updateTeachingLog(ctx: AuthContext, logId: string, input: TeachingLogUpdateInput, req: Request) {
  if (!canManage(ctx)) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền điều chỉnh công dạy');
  return prisma.$transaction(async (tx) => {
    const before = await tx.teachingLog.findUnique({ where: { id: logId }, select: { id: true, teacherId: true, sessionId: true, role: true, hours: true, rate: true, amount: true, monthKey: true, approved: true, session: { select: { class: { select: { branchId: true } } } } } });
    if (!before) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy bản ghi công dạy');
    assertBranch(ctx, before.session.class.branchId, 'điều chỉnh công dạy ở');
    if (before.approved) throw new AppError(409, 'TEACHING_LOG_APPROVED', 'Công dạy đã chốt, không thể chỉnh sửa');
    const hours = input.hours !== undefined ? new Prisma.Decimal(input.hours) : before.hours;
    const rate = input.rate !== undefined ? new Prisma.Decimal(input.rate) : before.rate;
    const targetRole = input.role ?? before.role;
    const updated = await tx.teachingLog.update({ where: { id: logId }, data: { role: targetRole, hours, rate, amount: hours.mul(rate) }, select: { id: true, teacherId: true, sessionId: true, role: true, hours: true, rate: true, amount: true, monthKey: true, approved: true } });
    await auditInTx(tx, ctx.id, 'TEACHING_LOG_UPDATED', 'TeachingLog', logId, { role: before.role, hours: before.hours.toString(), rate: before.rate.toString(), amount: before.amount.toString() }, { role: updated.role, hours: updated.hours.toString(), rate: updated.rate.toString(), amount: updated.amount.toString() }, metaFromRequest(req));
    return { ...updated, hours: updated.hours.toString(), rate: updated.rate.toString(), amount: updated.amount.toString() };
  });
}

export async function listPayrolls(ctx: AuthContext, query: PayrollListQuery) {
  if (!canManage(ctx) && !ctx.permissions.has('payroll.approve') && !ctx.permissions.has('payroll.view_own')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem bảng lương');
  const ownOnly = !canManage(ctx) && !ctx.permissions.has('payroll.approve') && ctx.permissions.has('payroll.view_own');
  const monthKey = query.monthKey;
  const teacher = ownOnly ? await prisma.teacherProfile.findUnique({ where: { userId: ctx.id }, select: { id: true } }) : null;
  if (ownOnly && !teacher) return { rows: [], total: 0 };
  if (!isChainWide(ctx) && !ownOnly && !ctx.branchId) throw new AppError(403, 'FORBIDDEN', 'Tài khoản chưa được gán chi nhánh');
  const where: Prisma.PayrollWhereInput = {
    ...(monthKey ? { monthKey } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(ownOnly && teacher ? { teacherId: teacher.id } : {}),
    ...(!ownOnly && (isChainWide(ctx) ? (query.branchId ? { branchId: query.branchId } : {}) : { branchId: ctx.branchId ?? '' })),
    ...(query.q ? { OR: [{ teacher: { user: { fullName: { contains: query.q, mode: 'insensitive' } } } }, { teacher: { teacherCode: { contains: query.q, mode: 'insensitive' } } }, { branch: { name: { contains: query.q, mode: 'insensitive' } } }] } : {}),
  };
  const [rows, total] = await prisma.$transaction([
    prisma.payroll.findMany({ where, orderBy: [{ monthKey: 'desc' }, { teacher: { user: { fullName: 'asc' } } }], skip: (query.page - 1) * query.limit, take: query.limit, select: payrollSelect }),
    prisma.payroll.count({ where }),
  ]);
  return { rows: rows.map(payrollView), total };
}

export async function finalizePayrolls(ctx: AuthContext, input: { monthKey: string; branchId?: string }, req: Request) {
  if (!canManage(ctx)) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền chốt bảng lương');
  const range = monthRange(input.monthKey);
  const branchId = isChainWide(ctx) ? input.branchId : ctx.branchId;
  if (!isChainWide(ctx) && !branchId) throw new AppError(403, 'FORBIDDEN', 'Tài khoản chưa được gán chi nhánh');
  const meta = metaFromRequest(req);
  return prisma.$transaction(async (tx) => {
    const logs = await tx.teachingLog.findMany({ where: { monthKey: input.monthKey, ...(branchId ? { session: { class: { branchId } } } : {}) }, select: { id: true, teacherId: true, hours: true, amount: true, role: true, session: { select: { class: { select: { branchId: true } } } } } });
    if (logs.length === 0) throw new AppError(409, 'NO_TEACHING_LOGS', 'Chưa có công giờ dạy trong tháng để chốt bảng lương');
    const grouped = new Map<string, { branchId: string; hours: Prisma.Decimal; base: Prisma.Decimal }>();
    const logIds: string[] = [];
    for (const log of logs) {
      logIds.push(log.id);
      const key = `${log.teacherId}:${log.session.class.branchId}`;
      const old = grouped.get(key) ?? { branchId: log.session.class.branchId, hours: new Prisma.Decimal(0), base: new Prisma.Decimal(0) };
      old.hours = old.hours.plus(log.hours); old.base = old.base.plus(log.amount); grouped.set(key, old);
    }
    const saved: Array<Prisma.PayrollGetPayload<{ select: typeof payrollSelect }>> = [];
    for (const [key, item] of grouped) {
      const teacherId = key.split(':')[0];
      assertBranch(ctx, item.branchId, 'chốt bảng lương ở');
      const existing = await tx.payroll.findUnique({ where: { teacherId_monthKey: { teacherId, monthKey: input.monthKey } }, select: { id: true, status: true, bonus: true, deduction: true, baseSalary: true, totalHours: true, netPay: true } });
      if (existing && existing.status !== 'DRAFT') throw new AppError(409, 'PAYROLL_LOCKED', 'Bảng lương tháng đã được duyệt hoặc thanh toán, không thể chốt lại');
      const bonus = existing?.bonus ?? new Prisma.Decimal(0);
      const deduction = existing?.deduction ?? new Prisma.Decimal(0);
      const net = item.base.plus(bonus).minus(deduction);
      if (existing) {
        await tx.payroll.update({ where: { id: existing.id }, data: { branchId: item.branchId, totalHours: item.hours, baseSalary: item.base, netPay: net, status: 'DRAFT' } });
        await auditInTx(tx, ctx.id, 'PAYROLL_FINALIZED', 'Payroll', existing.id, { totalHours: existing.totalHours.toString(), baseSalary: existing.baseSalary.toString(), netPay: existing.netPay.toString() }, { monthKey: input.monthKey, totalHours: item.hours.toString(), baseSalary: item.base.toString(), netPay: net.toString() }, meta);
      } else {
        const row = await tx.payroll.create({ data: { branchId: item.branchId, teacherId, monthKey: input.monthKey, totalHours: item.hours, baseSalary: item.base, bonus, deduction, netPay: net, status: 'DRAFT' }, select: { id: true } });
        await auditInTx(tx, ctx.id, 'PAYROLL_FINALIZED', 'Payroll', row.id, undefined, { monthKey: input.monthKey, teacherId, branchId: item.branchId, totalHours: item.hours.toString(), baseSalary: item.base.toString(), netPay: net.toString() }, meta);
      }
    }
    await tx.teachingLog.updateMany({ where: { id: { in: logIds } }, data: { approved: true } });
    const rows = await tx.payroll.findMany({ where: { monthKey: input.monthKey, ...(branchId ? { branchId } : {}) }, orderBy: [{ teacher: { user: { fullName: 'asc' } } }], select: payrollSelect });
    saved.push(...rows);
    return { monthKey: input.monthKey, rows: saved.map(payrollView) };
  });
}

export async function adjustPayroll(ctx: AuthContext, payrollId: string, input: PayrollAdjustInput, req: Request) {
  if (!canManage(ctx)) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền điều chỉnh thưởng/phạt');
  return prisma.$transaction(async (tx) => {
    const before = await tx.payroll.findUnique({ where: { id: payrollId }, select: { id: true, branchId: true, status: true, baseSalary: true, bonus: true, deduction: true, netPay: true, note: true } });
    if (!before) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy bảng lương');
    assertBranch(ctx, before.branchId, 'điều chỉnh bảng lương ở');
    if (before.status !== 'DRAFT') throw new AppError(409, 'PAYROLL_LOCKED', 'Bảng lương đã khóa sau khi duyệt, không thể điều chỉnh');
    const bonus = new Prisma.Decimal(input.bonus); const deduction = new Prisma.Decimal(input.deduction);
    const net = before.baseSalary.plus(bonus).minus(deduction);
    if (net.lt(0)) throw new AppError(400, 'VALIDATION_ERROR', 'Khấu trừ không được lớn hơn lương cơ bản cộng thưởng');
    const updated = await tx.payroll.update({ where: { id: payrollId }, data: { bonus, deduction, netPay: net, note: input.note ?? before.note }, select: payrollSelect });
    await auditInTx(tx, ctx.id, 'PAYROLL_ADJUSTED', 'Payroll', payrollId, { bonus: before.bonus.toString(), deduction: before.deduction.toString(), netPay: before.netPay.toString() }, { bonus: bonus.toString(), deduction: deduction.toString(), netPay: net.toString(), note: input.note ?? before.note }, metaFromRequest(req));
    return payrollView(updated);
  });
}

export async function transitionPayrollStatus(ctx: AuthContext, input: { monthKey: string; status: 'REVIEWED' | 'APPROVED' | 'PAID'; branchId?: string }, req: Request) {
  if (input.status === 'APPROVED' || input.status === 'PAID') { if (!canApprove(ctx)) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền duyệt hoặc thanh toán bảng lương'); }
  if (!canManage(ctx) && !ctx.permissions.has('payroll.approve')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền cập nhật bảng lương');
  const branchId = isChainWide(ctx) ? input.branchId : ctx.branchId;
  if (!isChainWide(ctx) && !branchId) throw new AppError(403, 'FORBIDDEN', 'Tài khoản chưa được gán chi nhánh');
  const rank: Record<string, number> = { DRAFT: 0, REVIEWED: 1, APPROVED: 2, PAID: 3 };
  return prisma.$transaction(async (tx) => {
    const rows = await tx.payroll.findMany({ where: { monthKey: input.monthKey, ...(branchId ? { branchId } : {}) }, select: { id: true, branchId: true, status: true } });
    if (rows.length === 0) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy bảng lương của tháng');
    for (const row of rows) {
      assertBranch(ctx, row.branchId, 'duyệt bảng lương ở');
      const next: Record<string, string> = { DRAFT: 'REVIEWED', REVIEWED: 'APPROVED', APPROVED: 'PAID' };
      if (next[row.status] !== input.status || rank[input.status] <= rank[row.status]) throw new AppError(409, 'INVALID_PAYROLL_TRANSITION', `Không thể chuyển bảng lương từ ${row.status} sang ${input.status}`);
    }
    const updated = await tx.payroll.updateMany({ where: { monthKey: input.monthKey, ...(branchId ? { branchId } : {}) }, data: { status: input.status, ...(input.status === 'APPROVED' || input.status === 'PAID' ? { approvedById: ctx.id, approvedAt: new Date() } : {}) } });
    for (const row of rows) await auditInTx(tx, ctx.id, `PAYROLL_${input.status}`, 'Payroll', row.id, { status: row.status }, { status: input.status, monthKey: input.monthKey }, metaFromRequest(req));
    return { monthKey: input.monthKey, status: input.status, updated: updated.count, rows: (await tx.payroll.findMany({ where: { monthKey: input.monthKey, ...(branchId ? { branchId } : {}) }, select: payrollSelect })).map(payrollView) };
  });
}

/** Tạo mã tham chiếu khi lưu công dạy; dùng UUID local để giữ ổn định tên tệp nếu cần mở rộng. */
export function teachingLogUid(): string { return randomUUID(); }
