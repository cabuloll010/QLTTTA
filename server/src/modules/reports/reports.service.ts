import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { chromium, type Browser } from 'playwright';
import ExcelJS from 'exceljs';
import { Prisma } from '@prisma/client';
import type { Request } from 'express';
import { prisma } from '../../config/prisma';
import { env } from '../../config/env';
import type { AuthContext } from '../../middlewares/auth';
import { AppError } from '../../utils/apiResponse';
import { metaFromRequest } from '../audit/audit.service';
import { auditInTx, isChainWide } from '../students/students.service';
import type { DashboardQuery, ExportQuery, ExportType, Perspective } from './reports.schema';

let browserPromise: Promise<Browser> | null = null;
function chromePath(): string | undefined { if (process.env.PLAYWRIGHT_CHROMIUM_PATH) return process.env.PLAYWRIGHT_CHROMIUM_PATH; const bundled = chromium.executablePath(); if (bundled && existsSync(bundled)) return bundled; if (process.platform === 'linux' && existsSync('/usr/bin/google-chrome')) return '/usr/bin/google-chrome'; return undefined; }
function getBrowser() { if (!browserPromise) { const executablePath = chromePath(); browserPromise = chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) }).catch((error) => { browserPromise = null; throw error; }); } return browserPromise; }
export async function closeReportBrowser() { if (browserPromise) { const browser = await browserPromise.catch(() => null); browserPromise = null; await browser?.close().catch(() => undefined); } }
const FINANCE_STAFF_PERMISSIONS = ['finance.invoice_manage', 'finance.payment_record', 'finance.expense_manage', 'finance.refund_approve', 'finance.export'];
function isFinanceStaff(ctx: AuthContext): boolean { return isChainWide(ctx) || FINANCE_STAFF_PERMISSIONS.some((permission) => ctx.permissions.has(permission)); }
function canViewPerspective(ctx: AuthContext, perspective: Perspective): boolean {
  const grant: Record<Perspective, string[]> = {
    SUPER_ADMIN: ['system.manage'], BRANCH_MANAGER: ['class.manage', 'enrollment.approve', 'branch.manage', 'room.manage'], COUNSELOR: ['crm.view'], ACCOUNTANT: ['finance.export', 'finance.invoice_manage', 'finance.payment_record', 'finance.expense_manage', 'finance.refund_approve', 'payroll.manage', 'payroll.approve'], TEACHER: ['lms.grade', 'payroll.view_own'], STUDENT: ['enrollment.view', 'lms.view'],
  };
  if (perspective === 'SUPER_ADMIN') return ctx.permissions.has('system.manage');
  return grant[perspective].some((permission) => ctx.permissions.has(permission));
}
function choosePerspective(ctx: AuthContext, requested?: Perspective): Perspective {
  if (requested) { if (!canViewPerspective(ctx, requested)) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem dashboard theo góc nhìn này'); return requested; }
  if (ctx.permissions.has('system.manage')) return 'SUPER_ADMIN';
  if (isFinanceStaff(ctx)) return 'ACCOUNTANT';
  if (ctx.permissions.has('crm.view') && !ctx.permissions.has('class.manage') && !ctx.permissions.has('enrollment.approve')) return 'COUNSELOR';
  if (ctx.permissions.has('class.manage') || ctx.permissions.has('enrollment.approve') || ctx.permissions.has('branch.manage')) return 'BRANCH_MANAGER';
  if (ctx.permissions.has('lms.grade') || ctx.permissions.has('payroll.view_own')) return 'TEACHER';
  return 'STUDENT';
}
function monthRange(month: string) { const [year, monthNo] = month.split('-').map(Number); return { from: new Date(Date.UTC(year, monthNo - 1, 1)), to: new Date(Date.UTC(year, monthNo, 1)) }; }
function prismaMonth(month: string) { const range = monthRange(month); return { gte: range.from, lt: range.to }; }
function monthFormat(date: Date) { return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`; }
function sixMonthKeys(month: string) { const [year, monthNo] = month.split('-').map(Number); const result: string[] = []; for (let offset = 5; offset >= 0; offset -= 1) { const date = new Date(Date.UTC(year, monthNo - 1 - offset, 1)); result.push(monthFormat(date)); } return result; }
function dayStart(date: Date) { return new Date(`${new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(date)}T00:00:00+07:00`); }
function toNum(value: Prisma.Decimal | number | null | undefined) { return Number(value ?? 0); }
function vnd(value: number) { return `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 }).format(value)}₫`; }
function appMonth(value: Date) { return new Intl.DateTimeFormat('vi-VN', { month: 'long', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' }).format(value); }

async function resolveScope(ctx: AuthContext, requestedBranch?: string) {
  if (isChainWide(ctx)) return requestedBranch ? { branchId: requestedBranch } : {};
  if (requestedBranch && requestedBranch !== ctx.branchId) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem chi nhánh khác');
  if (ctx.branchId) return { branchId: ctx.branchId };
  if (ctx.permissions.has('payroll.view_own')) return {};
  return { branchId: '__none__' };
}

/** Tập trung hóa 6 góc nhìn dashboard từ dữ liệu nghiệp vụ thực; không đọc mọi vai trò khi không có quyền. */
export async function getRoleDashboard(ctx: AuthContext, query: DashboardQuery) {
  if (!query.month && !ctx.permissions.size) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem dashboard');
  const perspective = choosePerspective(ctx, query.perspective);
  const month = query.month ?? monthFormat(new Date());
  const range = monthRange(month);
  const scope = await resolveScope(ctx, query.branchId);
  const branchId = 'branchId' in scope ? scope.branchId : undefined;
  const summary = { perspective, month, branchId: branchId ?? null, kpis: [] as Array<{ key: string; label: string; value: string | number; unit?: string; hint?: string }>, series: [] as Array<Record<string, string | number>>, tables: {} as Record<string, unknown[]> };

  if (perspective === 'SUPER_ADMIN' || perspective === 'BRANCH_MANAGER') {
    const [branches, classCount, students, leads, invoices, expenses, payroll, openTickets] = await Promise.all([
      prisma.branch.count({ where: branchId ? { id: branchId } : {} }),
      prisma.class.count({ where: { ...(branchId ? { branchId } : {}), status: { in: ['PLANNED', 'OPEN', 'ONGOING'] } } }),
      prisma.studentProfile.count({ where: { user: branchId ? { branchId } : {} } }),
      prisma.lead.groupBy({ by: ['status'], where: { ...(branchId ? { branchId } : {}), createdAt: { gte: range.from, lt: range.to } }, _count: { _all: true } }),
      prisma.invoice.aggregate({ where: { ...(branchId ? { branchId } : {}), status: { not: 'CANCELLED' }, createdAt: { gte: range.from, lt: range.to } }, _sum: { totalAmount: true, paidAmount: true } }),
      prisma.expense.aggregate({ where: { ...(branchId ? { branchId } : {}), expenseDate: { gte: range.from, lt: range.to } }, _sum: { amount: true } }),
      prisma.payroll.aggregate({ where: { ...(branchId ? { branchId } : {}), monthKey: month, status: { in: ['APPROVED', 'PAID'] } }, _sum: { netPay: true } }),
      prisma.ticket.count({ where: { status: { in: ['OPEN', 'IN_PROGRESS'] }, ...(branchId ? { opener: { branchId } } : {}) } }),
    ]);
    summary.kpis.push({ key: 'branches', label: 'Chi nhánh', value: branches }, { key: 'classes', label: 'Lớp đang vận hành', value: classCount }, { key: 'students', label: 'Học viên', value: students }, { key: 'revenue', label: 'Học phí ghi nhận', value: vnd(toNum(invoices._sum.totalAmount)) }, { key: 'collected', label: 'Thực thu', value: vnd(toNum(invoices._sum.paidAmount)) }, { key: 'expenses', label: 'Chi phí vận hành', value: vnd(toNum(expenses._sum.amount)) }, { key: 'payroll', label: 'Lương đã duyệt', value: vnd(toNum(payroll._sum.netPay)) }, { key: 'tickets', label: 'Ticket cần xử lý', value: openTickets });
    summary.tables.leadsByStatus = leads.map((row) => ({ status: row.status, count: row._count._all }));
    const trend = sixMonthKeys(month);
    const payments = await prisma.payment.findMany({ where: { status: 'PAID', paidAt: { gte: monthRange(trend[0]).from, lt: range.to }, ...(branchId ? { invoice: { branchId } } : {}) }, select: { amount: true, paidAt: true } });
    const map = new Map(trend.map((key) => [key, 0])); for (const payment of payments) if (payment.paidAt) { const key = monthFormat(new Date(Date.UTC(payment.paidAt.getUTCFullYear(), payment.paidAt.getUTCMonth(), 1))); map.set(key, (map.get(key) ?? 0) + Number(payment.amount)); }
    summary.series = [...map.entries()].map(([key, amount]) => ({ key, collected: amount }));
  } else if (perspective === 'COUNSELOR') {
    const [leadRows, enrolled, scheduledTests, activities] = await Promise.all([
      prisma.lead.groupBy({ by: ['status'], where: { counselorId: ctx.id, createdAt: { gte: range.from, lt: range.to }, ...(branchId ? { branchId } : {}) }, _count: { _all: true } }),
      prisma.lead.count({ where: { counselorId: ctx.id, status: 'ENROLLED', convertedAt: { gte: range.from, lt: range.to }, ...(branchId ? { branchId } : {}) } }),
      prisma.lead.count({ where: { counselorId: ctx.id, status: 'TEST_SCHEDULED', ...(branchId ? { branchId } : {}) } }),
      prisma.leadActivity.count({ where: { authorId: ctx.id, createdAt: { gte: range.from, lt: range.to } } }),
    ]);
    const leadTotal = leadRows.reduce((sum, row) => sum + row._count._all, 0);
    summary.kpis.push({ key: 'leads', label: 'Lead trong tháng', value: leadTotal }, { key: 'enrolled', label: 'Đã chuyển đổi', value: enrolled }, { key: 'conversion', label: 'Tỷ lệ chuyển đổi', value: leadTotal ? `${Math.round(enrolled * 1000 / leadTotal) / 10}%` : '0%' }, { key: 'tests', label: 'Lịch kiểm tra chờ', value: scheduledTests }, { key: 'activities', label: 'Hoạt động chăm sóc', value: activities });
    summary.tables.leadsByStatus = leadRows.map((row) => ({ status: row.status, count: row._count._all }));
  } else if (perspective === 'ACCOUNTANT') {
    const [invoiceAgg, paid, overdue, expenses, payroll, pendingRefunds] = await Promise.all([
      prisma.invoice.aggregate({ where: { ...(isFinanceStaff(ctx) ? (branchId ? { branchId } : {}) : { enrollment: { student: { userId: ctx.id } } }), status: { not: 'CANCELLED' }, createdAt: { gte: range.from, lt: range.to } }, _sum: { totalAmount: true, paidAmount: true } }),
      prisma.payment.aggregate({ where: { status: 'PAID', paidAt: { gte: range.from, lt: range.to }, ...(isFinanceStaff(ctx) ? (branchId ? { invoice: { branchId } } : {}) : { invoice: { enrollment: { student: { userId: ctx.id } } } }) }, _sum: { amount: true } }),
      prisma.invoice.aggregate({ where: { ...(isFinanceStaff(ctx) ? (branchId ? { branchId } : {}) : { enrollment: { student: { userId: ctx.id } } }), status: { in: ['UNPAID', 'PARTIAL', 'OVERDUE'] }, dueDate: { lt: new Date() } }, _sum: { totalAmount: true, paidAmount: true }, _count: { _all: true } }),
      prisma.expense.aggregate({ where: { ...(isFinanceStaff(ctx) ? (branchId ? { branchId } : {}) : { id: '__none__' }), expenseDate: { gte: range.from, lt: range.to } }, _sum: { amount: true } }),
      prisma.payroll.aggregate({ where: { ...(isFinanceStaff(ctx) ? (branchId ? { branchId } : {}) : { id: '__none__' }), monthKey: month }, _sum: { netPay: true }, _count: { _all: true } }),
      prisma.refundRequest.count({ where: { status: 'PENDING', ...(isFinanceStaff(ctx) ? (branchId ? { invoice: { branchId } } : {}) : { requestedById: ctx.id }) } }),
    ]);
    summary.kpis.push({ key: 'invoiced', label: 'Hóa đơn trong kỳ', value: vnd(toNum(invoiceAgg._sum.totalAmount)) }, { key: 'collected', label: 'Tiền thực thu', value: vnd(toNum(paid._sum.amount)) }, { key: 'debt', label: 'Công nợ quá hạn', value: vnd(toNum(overdue._sum.totalAmount) - toNum(overdue._sum.paidAmount)), hint: `${overdue._count._all} hóa đơn` }, { key: 'expenses', label: 'Chi phí kỳ này', value: vnd(toNum(expenses._sum.amount)) }, { key: 'payroll', label: 'Bảng lương', value: payroll._count._all, hint: vnd(toNum(payroll._sum.netPay)) }, { key: 'refunds', label: 'Yêu cầu hoàn tiền chờ duyệt', value: pendingRefunds });
  } else if (perspective === 'TEACHER') {
    const teacher = await prisma.teacherProfile.findUnique({ where: { userId: ctx.id }, select: { id: true, teacherCode: true } });
    const [hours, pendingGrades, payroll, sessions] = await Promise.all([
      teacher ? prisma.teachingLog.aggregate({ where: { teacherId: teacher.id, monthKey: month }, _sum: { hours: true, amount: true }, _count: { _all: true } }) : Promise.resolve({ _sum: { hours: null, amount: null }, _count: { _all: 0 } }),
      prisma.submission.count({ where: { gradedAt: null, assignment: { class: { OR: [{ mainTeacher: { userId: ctx.id } }, { assistantTeacher: { userId: ctx.id } }] } } } }),
      teacher ? prisma.payroll.findUnique({ where: { teacherId_monthKey: { teacherId: teacher.id, monthKey: month } }, select: { netPay: true, status: true } }) : Promise.resolve(null),
      prisma.classSession.count({ where: { sessionDate: { gte: range.from, lt: range.to }, status: 'SCHEDULED', class: { OR: [{ mainTeacher: { userId: ctx.id } }, { assistantTeacher: { userId: ctx.id } }] } } }),
    ]);
    summary.kpis.push({ key: 'hours', label: 'Giờ dạy tháng', value: `${toNum(hours._sum.hours).toFixed(2)} giờ`, hint: vnd(toNum(hours._sum.amount)) }, { key: 'classes', label: 'Buổi sắp dạy', value: sessions }, { key: 'grading', label: 'Bài nộp chờ chấm', value: pendingGrades }, { key: 'payroll', label: 'Lương tháng', value: payroll ? vnd(Number(payroll.netPay)) : 'Chưa chốt', hint: payroll?.status ?? 'DRAFT' });
    if (teacher) summary.tables.teachingLogs = (await prisma.teachingLog.findMany({ where: { teacherId: teacher.id, monthKey: month }, orderBy: { createdAt: 'desc' }, take: 8, select: { hours: true, amount: true, role: true, session: { select: { sessionDate: true, class: { select: { code: true } } } } } })).map((row) => ({ date: row.session.sessionDate.toISOString(), class: row.session.class.code, role: row.role, hours: row.hours.toString(), amount: row.amount.toString() }));
  } else {
    const profile = await prisma.studentProfile.findUnique({ where: { userId: ctx.id }, select: { id: true } });
    if (!profile) throw new AppError(403, 'FORBIDDEN', 'Tài khoản chưa có hồ sơ học viên');
    const [enrollments, invoices, submissions, notifications] = await Promise.all([
      prisma.enrollment.count({ where: { studentId: profile.id, status: 'ACTIVE' } }),
      prisma.invoice.aggregate({ where: { enrollment: { studentId: profile.id }, status: { not: 'CANCELLED' } }, _sum: { totalAmount: true, paidAmount: true }, _count: { _all: true } }),
      prisma.submission.count({ where: { enrollment: { studentId: profile.id }, gradedAt: null } }),
      prisma.notification.count({ where: { userId: ctx.id, isRead: false } }),
    ]);
    summary.kpis.push({ key: 'enrollments', label: 'Khóa đang học', value: enrollments }, { key: 'tuition', label: 'Học phí còn nợ', value: vnd(toNum(invoices._sum.totalAmount) - toNum(invoices._sum.paidAmount)), hint: `${invoices._count._all} hóa đơn` }, { key: 'submissions', label: 'Bài nộp chờ chấm', value: submissions }, { key: 'notifications', label: 'Thông báo chưa đọc', value: notifications });
  }
  return summary;
}

interface ReportRows { columns: Array<{ header: string; key: string; width?: number }>; rows: Array<Record<string, string | number | null>>; title: string; }
function dateFilter(query: ExportQuery) { const where: { gte?: Date; lte?: Date } = {}; if (query.from) where.gte = new Date(`${query.from}T00:00:00+07:00`); if (query.to) where.lte = new Date(`${query.to}T23:59:59.999+07:00`); return Object.keys(where).length ? where : undefined; }
async function reportRows(ctx: AuthContext, type: ExportType, query: ExportQuery): Promise<ReportRows> {
  const scope = await resolveScope(ctx, query.branchId); const branchId = 'branchId' in scope ? scope.branchId : undefined; const dates = dateFilter(query);
  if (type === 'classes') {
    if (!ctx.permissions.has('class.view') && !ctx.permissions.has('finance.export')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xuất danh sách lớp');
    const rows = await prisma.class.findMany({ where: { ...(branchId ? { branchId } : {}), ...(dates ? { startDate: dates } : {}) }, orderBy: [{ startDate: 'desc' }, { code: 'asc' }], take: 10000, select: { code: true, name: true, status: true, startDate: true, endDate: true, maxStudents: true, branch: { select: { name: true } }, course: { select: { code: true, name: true } }, _count: { select: { enrollments: { where: { status: 'ACTIVE' } } } } } });
    return { title: 'Danh sách lớp', columns: [{ header: 'Mã lớp', key: 'code' }, { header: 'Tên lớp', key: 'name', width: 32 }, { header: 'Khóa học', key: 'course', width: 30 }, { header: 'Chi nhánh', key: 'branch', width: 28 }, { header: 'Trạng thái', key: 'status' }, { header: 'Khai giảng', key: 'startDate' }, { header: 'Kết thúc', key: 'endDate' }, { header: 'Sĩ số', key: 'students' }, { header: 'Tối đa', key: 'max' }], rows: rows.map((row) => ({ code: row.code, name: row.name, course: `${row.course.code} — ${row.course.name}`, branch: row.branch.name, status: row.status, startDate: row.startDate.toISOString().slice(0, 10), endDate: row.endDate.toISOString().slice(0, 10), students: row._count.enrollments, max: row.maxStudents })) };
  }
  if (type === 'grades') {
    if (!ctx.permissions.has('lms.view') && !ctx.permissions.has('finance.export')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xuất bảng điểm');
    const classScope = ctx.permissions.has('lms.grade') ? { ...(branchId ? { branchId } : {}), OR: [{ mainTeacher: { userId: ctx.id } }, { assistantTeacher: { userId: ctx.id } }] } : branchId ? { branchId } : undefined;
    const studentProfile = ctx.permissions.has('lms.grade') ? null : await prisma.studentProfile.findUnique({ where: { userId: ctx.id }, select: { id: true } });
    if (!ctx.permissions.has('lms.grade') && !ctx.permissions.has('finance.export') && !studentProfile) throw new AppError(403, 'FORBIDDEN', 'Tài khoản chưa có hồ sơ học viên');
    const rows = await prisma.grade.findMany({
      where: {
        ...(query.monthKey ? { recordedAt: prismaMonth(query.monthKey) } : dates ? { recordedAt: dates } : {}),
        enrollment: {
          status: { not: 'DROPPED' },
          ...(studentProfile ? { studentId: studentProfile.id } : {}),
          ...(classScope ? { class: classScope } : {}),
        },
      },
      orderBy: [{ recordedAt: 'desc' }],
      take: 20000,
      select: {
        assessment: true, skill: true, score: true, weight: true, remark: true, recordedAt: true,
        enrollment: {
          select: {
            student: { select: { studentCode: true, user: { select: { fullName: true } } } },
            class: { select: { code: true, branch: { select: { name: true } }, course: { select: { name: true } } } },
          },
        },
      },
    });
    return { title: 'Bảng điểm học viên', columns: [{ header: 'Học viên', key: 'student', width: 28 }, { header: 'Mã học viên', key: 'studentCode' }, { header: 'Lớp', key: 'class' }, { header: 'Khóa học', key: 'course', width: 30 }, { header: 'Chi nhánh', key: 'branch', width: 28 }, { header: 'Kỳ', key: 'assessment', width: 24 }, { header: 'Kỹ năng', key: 'skill' }, { header: 'Điểm', key: 'score' }, { header: 'Trọng số', key: 'weight' }, { header: 'Nhận xét', key: 'remark', width: 36 }, { header: 'Ngày nhập', key: 'recordedAt' }], rows: rows.map((row) => ({ student: row.enrollment.student.user.fullName, studentCode: row.enrollment.student.studentCode, class: row.enrollment.class.code, course: row.enrollment.class.course.name, branch: row.enrollment.class.branch.name, assessment: row.assessment, skill: row.skill ?? '', score: Number(row.score), weight: Number(row.weight), remark: row.remark ?? '', recordedAt: row.recordedAt.toISOString().slice(0, 10) })) };
  }
  if (type === 'payroll') {
    if (!ctx.permissions.has('payroll.manage') && !ctx.permissions.has('payroll.approve') && !ctx.permissions.has('finance.export') && !ctx.permissions.has('payroll.view_own')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xuất bảng lương');
    const teacherId = ctx.permissions.has('payroll.view_own') && !ctx.permissions.has('payroll.manage') && !ctx.permissions.has('payroll.approve') ? (await prisma.teacherProfile.findUnique({ where: { userId: ctx.id }, select: { id: true } }))?.id : undefined;
    const rows = await prisma.payroll.findMany({ where: { ...(branchId ? { branchId } : {}), ...(query.monthKey ? { monthKey: query.monthKey } : {}), ...(teacherId ? { teacherId } : {}), ...(dates ? { createdAt: dates } : {}) }, orderBy: [{ monthKey: 'desc' }, { teacher: { user: { fullName: 'asc' } } }], take: 10000, select: { monthKey: true, totalHours: true, baseSalary: true, bonus: true, deduction: true, netPay: true, status: true, branch: { select: { name: true } }, teacher: { select: { teacherCode: true, user: { select: { fullName: true } } } } } });
    return { title: 'Bảng lương giảng viên', columns: [{ header: 'Tháng', key: 'month' }, { header: 'Giảng viên', key: 'teacher', width: 28 }, { header: 'Mã GV', key: 'teacherCode' }, { header: 'Chi nhánh', key: 'branch', width: 28 }, { header: 'Giờ dạy', key: 'hours' }, { header: 'Lương cơ bản', key: 'base' }, { header: 'Thưởng', key: 'bonus' }, { header: 'Khấu trừ', key: 'deduction' }, { header: 'Thực nhận', key: 'net' }, { header: 'Trạng thái', key: 'status' }], rows: rows.map((row) => ({ month: row.monthKey, teacher: row.teacher.user.fullName, teacherCode: row.teacher.teacherCode, branch: row.branch.name, hours: Number(row.totalHours), base: Number(row.baseSalary), bonus: Number(row.bonus), deduction: Number(row.deduction), net: Number(row.netPay), status: row.status })) };
  }
  if (type === 'debts') {
    if (!ctx.permissions.has('finance.view') && !ctx.permissions.has('finance.export')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xuất công nợ');
    const ownOnly = !isFinanceStaff(ctx);
    const ownProfile = ownOnly ? await prisma.studentProfile.findUnique({ where: { userId: ctx.id }, select: { id: true } }) : null;
    if (ownOnly && !ownProfile) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xuất công nợ của chi nhánh');
    const rows = await prisma.invoice.findMany({
      where: { ...(ownOnly ? { enrollment: { studentId: ownProfile!.id } } : branchId ? { branchId } : {}), status: { in: ['UNPAID', 'PARTIAL', 'OVERDUE'] }, ...(dates ? { dueDate: dates } : {}) },
      orderBy: [{ dueDate: 'asc' }],
      take: 10000,
      select: {
        invoiceNumber: true, totalAmount: true, paidAmount: true, dueDate: true, status: true,
        branch: { select: { name: true } },
        enrollment: {
          select: {
            student: { select: { studentCode: true, user: { select: { fullName: true } } } },
            class: { select: { code: true, course: { select: { name: true } } } },
          },
        },
      },
    });
    return { title: 'Công nợ học phí', columns: [{ header: 'Hóa đơn', key: 'invoice' }, { header: 'Học viên', key: 'student', width: 28 }, { header: 'Mã HV', key: 'studentCode' }, { header: 'Lớp', key: 'class' }, { header: 'Khóa học', key: 'course', width: 30 }, { header: 'Chi nhánh', key: 'branch', width: 28 }, { header: 'Tổng tiền', key: 'total' }, { header: 'Đã thu', key: 'paid' }, { header: 'Còn nợ', key: 'outstanding' }, { header: 'Đến hạn', key: 'dueDate' }, { header: 'Trạng thái', key: 'status' }], rows: rows.map((row) => ({ invoice: row.invoiceNumber, student: row.enrollment.student.user.fullName, studentCode: row.enrollment.student.studentCode, class: row.enrollment.class.code, course: row.enrollment.class.course.name, branch: row.branch.name, total: Number(row.totalAmount), paid: Number(row.paidAmount), outstanding: Number(row.totalAmount.minus(row.paidAmount)), dueDate: row.dueDate.toISOString().slice(0, 10), status: row.status })) };
  }
  if (!ctx.permissions.has('finance.view') && !ctx.permissions.has('finance.export')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xuất doanh thu');
  const ownOnly = !isFinanceStaff(ctx);
  const ownProfile = ownOnly ? await prisma.studentProfile.findUnique({ where: { userId: ctx.id }, select: { id: true } }) : null;
  if (ownOnly && !ownProfile) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xuất doanh thu của chi nhánh');
  const rows = await prisma.payment.findMany({
    where: {
      status: 'PAID',
      ...(dates ? { paidAt: dates } : {}),
      ...(query.monthKey ? { paidAt: prismaMonth(query.monthKey) } : {}),
      ...(ownOnly ? { invoice: { enrollment: { studentId: ownProfile!.id } } } : branchId ? { invoice: { branchId } } : {}),
    },
    orderBy: [{ paidAt: 'desc' }],
    take: 10000,
    select: {
      amount: true, method: true, refCode: true, paidAt: true,
      invoice: {
        select: {
          invoiceNumber: true,
          branch: { select: { name: true } },
          enrollment: {
            select: {
              student: { select: { studentCode: true, user: { select: { fullName: true } } } },
              class: { select: { code: true, course: { select: { name: true } } } },
            },
          },
        },
      },
    },
  });
  return { title: 'Doanh thu thực thu', columns: [{ header: 'Ngày thu', key: 'paidAt' }, { header: 'Mã giao dịch', key: 'reference', width: 24 }, { header: 'Hóa đơn', key: 'invoice' }, { header: 'Học viên', key: 'student', width: 28 }, { header: 'Mã HV', key: 'studentCode' }, { header: 'Lớp', key: 'class' }, { header: 'Khóa học', key: 'course', width: 30 }, { header: 'Chi nhánh', key: 'branch', width: 28 }, { header: 'Phương thức', key: 'method' }, { header: 'Số tiền', key: 'amount' }], rows: rows.map((row) => ({ paidAt: row.paidAt?.toISOString().slice(0, 10) ?? '', reference: row.refCode, invoice: row.invoice.invoiceNumber, student: row.invoice.enrollment.student.user.fullName, studentCode: row.invoice.enrollment.student.studentCode, class: row.invoice.enrollment.class.code, course: row.invoice.enrollment.class.course.name, branch: row.invoice.branch.name, method: row.method, amount: Number(row.amount) })) };
}

function safeFileName(value: string) { return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'bao-cao'; }
function escapeHtml(value: string) { return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char); }
async function makeWorkbook(report: ReportRows): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook(); workbook.creator = 'Meridian English ERP'; workbook.created = new Date(); workbook.subject = report.title;
  const sheet = workbook.addWorksheet(report.title.slice(0, 31));
  sheet.addRow([report.title]); sheet.mergeCells(1, 1, 1, report.columns.length);
  sheet.getRow(1).font = { name: 'Be Vietnam Pro', bold: true, size: 16, color: { argb: 'FF1E3A8A' } }; sheet.getRow(1).height = 28;
  sheet.addRow([`Xuất lúc ${new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}`]); sheet.mergeCells(2, 1, 2, report.columns.length); sheet.getRow(2).font = { name: 'Be Vietnam Pro', italic: true, size: 10, color: { argb: 'FF475569' } };
  const header = sheet.addRow(report.columns.map((column) => column.header)); header.font = { name: 'Be Vietnam Pro', bold: true, size: 10, color: { argb: 'FF0F172A' } }; header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } }; header.alignment = { vertical: 'middle', wrapText: true };
  report.columns.forEach((column, index) => { sheet.getColumn(index + 1).width = column.width ?? Math.max(14, Math.min(24, column.header.length + 4)); });
  for (const row of report.rows) { const values = report.columns.map((column) => row[column.key] ?? ''); const added = sheet.addRow(values); added.font = { name: 'Be Vietnam Pro', size: 10, color: { argb: 'FF0F172A' } }; added.alignment = { vertical: 'top', wrapText: true }; }
  sheet.views = [{ state: 'frozen', ySplit: 3 }]; sheet.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3, column: report.columns.length } };
  const buffer = await workbook.xlsx.writeBuffer(); return Buffer.from(buffer);
}
async function makeReportPdf(report: ReportRows, query: ExportQuery): Promise<Buffer> {
  const fontDir = require('node:path').dirname(require.resolve('@fontsource/be-vietnam-pro/package.json'));
  const regular = require('node:path').resolve(fontDir, 'files/be-vietnam-pro-vietnamese-400-normal.woff2');
  const semibold = require('node:path').resolve(fontDir, 'files/be-vietnam-pro-vietnamese-600-normal.woff2');
  const headers = report.columns.map((column) => `<th>${escapeHtml(column.header)}</th>`).join('');
  const rows = report.rows.slice(0, 2000).map((row) => `<tr>${report.columns.map((column) => `<td>${escapeHtml(String(row[column.key] ?? ''))}</td>`).join('')}</tr>`).join('');
  const html = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><style>@font-face{font-family:BeVietnam;src:url(${pathToFileURL(regular).href}) format('woff2');font-weight:400}@font-face{font-family:BeVietnam;src:url(${pathToFileURL(semibold).href}) format('woff2');font-weight:600}@page{size:A4 landscape;margin:10mm}*{box-sizing:border-box}body{font:10px BeVietnam,Arial,sans-serif;color:#0f172a;margin:0}.brand{font-size:20px;font-weight:600;color:#1e3a8a}.meta{color:#475569;font-size:9px;margin:4px 0 14px}h1{font-size:16px;margin:6px 0 0}table{width:100%;border-collapse:collapse}th,td{border:1px solid #e2e8f0;padding:5px 6px;text-align:left;vertical-align:top}th{background:#f1f5f9;color:#334155;font-size:8px;text-transform:uppercase}tr:nth-child(even){background:#f8fafc}.num{font-variant-numeric:tabular-nums}</style></head><body><div class="brand">Meridian English</div><h1>${escapeHtml(report.title)}</h1><div class="meta">Khoảng ngày: ${escapeHtml(query.from ?? '—')} đến ${escapeHtml(query.to ?? '—')} · Số dòng: ${report.rows.length} · Xuất lúc ${new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</div><table><thead><tr>${headers}</tr></thead><tbody>${rows}</tbody></table></body></html>`;
  const instance = await getBrowser(); const page = await instance.newPage({ viewport: { width: 1200, height: 850 } });
  try { await page.setContent(html, { waitUntil: 'networkidle' }); await page.evaluate(async () => { await document.fonts.ready; }); return Buffer.from(await page.pdf({ format: 'A4', landscape: true, printBackground: true })); } finally { await page.close(); }
}

export async function exportReport(ctx: AuthContext, type: ExportType, query: ExportQuery, req: Request) {
  const report = await reportRows(ctx, type, query);
  const bytes = query.format === 'xlsx' ? await makeWorkbook(report) : await makeReportPdf(report, query);
  await prisma.$transaction(async (tx) => { await auditInTx(tx, ctx.id, 'REPORT_EXPORTED', 'Report', type, undefined, { format: query.format, rows: report.rows.length, branchId: query.branchId ?? ctx.branchId, from: query.from ?? null, to: query.to ?? null, monthKey: query.monthKey ?? null }, metaFromRequest(req)); });
  return { bytes, fileName: `${safeFileName(report.title)}-${new Date().toISOString().slice(0, 10)}.${query.format}`, mimeType: query.format === 'xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'application/pdf', rows: report.rows.length };
}
