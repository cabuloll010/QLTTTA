import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import type { Request } from 'express';
import { prisma } from '../../config/prisma';
import type { AuthContext } from '../../middlewares/auth';
import { AppError } from '../../utils/apiResponse';
import { metaFromRequest, type AuditMeta } from '../audit/audit.service';
import { applyVoucherInTx } from '../vouchers/vouchers.service';
import { auditInTx, ensureStudentForLeadInTx, isChainWide, isStudentStaff, studentView, type StudentListRow } from '../students/students.service';
import type {
  ApproveRequestInput,
  CreateEnrollmentInput,
  CreateRequestInput,
  EnrollmentListQuery,
  RequestListQuery,
  ReviewRequestInput,
} from './enrollments.schema';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TZ_OFFSET = '+07:00';
const ENROLLABLE_CLASS_STATUSES: Array<'PLANNED' | 'OPEN' | 'ONGOING'> = ['OPEN', 'ONGOING'];
const SEAT_HOLDING_ENROLLMENT_STATUSES: Array<'ACTIVE' | 'RESERVED'> = ['ACTIVE', 'RESERVED'];
const PENDING_REQUEST_STATUSES: Array<'SUBMITTED' | 'MANAGER_REVIEWED'> = ['SUBMITTED', 'MANAGER_REVIEWED'];
type Tx = Prisma.TransactionClient;

const classBriefSelect = {
  id: true, code: true, name: true, branchId: true, courseId: true, maxStudents: true, minStudents: true,
  startDate: true, endDate: true, status: true,
  branch: { select: { id: true, code: true, name: true } },
  course: { select: { id: true, code: true, name: true, track: true, levelFrom: true, levelTo: true, totalSessions: true, tuitionFee: true } },
} as const;

const enrollmentSelect = {
  id: true, studentId: true, classId: true, enrolledAt: true, tuitionBase: true, discountAmount: true,
  finalTuition: true, sessionsBought: true, sessionsUsed: true, status: true, note: true, updatedAt: true,
  student: {
    select: {
      id: true, studentCode: true, status: true, parentName: true, parentPhone: true, parentEmail: true,
      user: { select: { id: true, fullName: true, email: true, phone: true, branchId: true } },
    },
  },
  class: { select: classBriefSelect },
  invoices: {
    orderBy: { createdAt: 'desc' as const },
    select: { id: true, invoiceNumber: true, voucherId: true, subtotal: true, discountAmount: true, totalAmount: true, paidAmount: true, dueDate: true, status: true, note: true, createdAt: true },
  },
  requests: {
    orderBy: { createdAt: 'desc' as const },
    select: { id: true, type: true, status: true, reason: true, remainingSessions: true, feeAdjustment: true, effectiveDate: true, createdAt: true, reviewedAt: true, approvedAt: true, decisionNote: true },
  },
} as const;

type EnrollmentRow = Prisma.EnrollmentGetPayload<{ select: typeof enrollmentSelect }>;

const requestSelect = {
  id: true, enrollmentId: true, type: true, status: true, fromClassId: true, toClassId: true, reason: true,
  remainingSessions: true, feeAdjustment: true, effectiveDate: true, createdById: true, reviewedById: true,
  reviewedAt: true, approvedById: true, approvedAt: true, decisionNote: true, createdAt: true, updatedAt: true,
  enrollment: {
    select: {
      id: true, status: true, sessionsBought: true, sessionsUsed: true, finalTuition: true, enrolledAt: true,
      student: { select: { id: true, studentCode: true, user: { select: { id: true, fullName: true, email: true, phone: true, branchId: true } } } },
      class: { select: classBriefSelect },
    },
  },
  fromClass: { select: { id: true, code: true, name: true } },
  toClass: { select: { id: true, code: true, name: true, status: true, branchId: true, courseId: true, maxStudents: true, startDate: true, endDate: true, branch: { select: { id: true, code: true, name: true } }, course: { select: { id: true, code: true, name: true, totalSessions: true, tuitionFee: true } } } },
  createdBy: { select: { id: true, fullName: true, email: true } },
  reviewedBy: { select: { id: true, fullName: true, email: true } },
  approvedBy: { select: { id: true, fullName: true, email: true } },
} as const;

type RequestRow = Prisma.EnrollmentRequestGetPayload<{ select: typeof requestSelect }>;

function assertUuid(value: string, message: string): void {
  if (!UUID_RE.test(value)) throw new AppError(404, 'NOT_FOUND', message);
}
function isP2002(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
}
function isP2034(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2034';
}
function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}
function overlaps(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && aEnd > bStart;
}
function iso(value: Date | null): string | null {
  return value?.toISOString() ?? null;
}
function roundVnd(value: Prisma.Decimal): Prisma.Decimal {
  return value.toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP);
}
function remainingOf(enrollment: { sessionsBought: number; sessionsUsed: number }): number {
  return Math.max(0, enrollment.sessionsBought - enrollment.sessionsUsed);
}
function invoiceNumber(): string {
  const date = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  return `HD${date}-${randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`;
}
function studentName(row: { user: { fullName: string } }): string {
  return row.user.fullName;
}

function enrollmentView(row: EnrollmentRow) {
  return {
    ...row,
    enrolledAt: row.enrolledAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    tuitionBase: row.tuitionBase.toString(),
    discountAmount: row.discountAmount.toString(),
    finalTuition: row.finalTuition.toString(),
    class: { ...row.class, startDate: row.class.startDate.toISOString(), endDate: row.class.endDate.toISOString(), course: { ...row.class.course, tuitionFee: row.class.course.tuitionFee.toString() } },
    invoices: row.invoices.map((invoice) => ({
      ...invoice, subtotal: invoice.subtotal.toString(), discountAmount: invoice.discountAmount.toString(),
      totalAmount: invoice.totalAmount.toString(), paidAmount: invoice.paidAmount.toString(),
      dueDate: invoice.dueDate.toISOString(), createdAt: invoice.createdAt.toISOString(), outstanding: invoice.totalAmount.minus(invoice.paidAmount).toString(),
    })),
    requests: row.requests.map((request) => ({
      ...request, feeAdjustment: request.feeAdjustment.toString(), effectiveDate: iso(request.effectiveDate),
      createdAt: request.createdAt.toISOString(), reviewedAt: iso(request.reviewedAt), approvedAt: iso(request.approvedAt),
    })),
  };
}

function requestView(row: RequestRow) {
  return {
    ...row,
    feeAdjustment: row.feeAdjustment.toString(),
    effectiveDate: iso(row.effectiveDate), reviewedAt: iso(row.reviewedAt), approvedAt: iso(row.approvedAt),
    createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
    enrollment: {
      ...row.enrollment,
      enrolledAt: row.enrollment.enrolledAt.toISOString(),
      finalTuition: row.enrollment.finalTuition.toString(),
      class: { ...row.enrollment.class, startDate: row.enrollment.class.startDate.toISOString(), endDate: row.enrollment.class.endDate.toISOString(), course: { ...row.enrollment.class.course, tuitionFee: row.enrollment.class.course.tuitionFee.toString() } },
      remainingSessions: remainingOf(row.enrollment),
    },
    toClass: row.toClass ? {
      ...row.toClass,
      startDate: row.toClass.startDate.toISOString(),
      endDate: row.toClass.endDate.toISOString(),
      course: { ...row.toClass.course, tuitionFee: row.toClass.course.tuitionFee.toString() },
    } : null,
    fromClass: row.fromClass,
  };
}

function assertBranchAccess(ctx: AuthContext, branchId: string, action = 'truy cập'): void {
  if (isChainWide(ctx)) return;
  if (!ctx.branchId) throw new AppError(403, 'FORBIDDEN', 'Tài khoản chưa được gán chi nhánh');
  if (ctx.branchId !== branchId) throw new AppError(403, 'FORBIDDEN', `Bạn không có quyền ${action} dữ liệu của chi nhánh khác`);
}

function assertEnrollmentScope(ctx: AuthContext, enrollment: { student: { user: { id: string; branchId: string | null } }; class: { branchId: string } }): void {
  if (isChainWide(ctx)) return;
  if (enrollment.student.user.id === ctx.id) return;
  if (isStudentStaff(ctx) && ctx.branchId && ctx.branchId === enrollment.class.branchId) return;
  throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền truy cập ghi danh này');
}

async function lockClassRow(tx: Tx, classId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "Class" WHERE id = ${classId}::uuid FOR UPDATE`;
}
async function lockStudentRow(tx: Tx, studentId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "StudentProfile" WHERE id = ${studentId}::uuid FOR UPDATE`;
}
async function lockEnrollmentRow(tx: Tx, enrollmentId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "Enrollment" WHERE id = ${enrollmentId}::uuid FOR UPDATE`;
}
async function lockRequestRow(tx: Tx, requestId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "EnrollmentRequest" WHERE id = ${requestId}::uuid FOR UPDATE`;
}

/** Kiểm tra trùng lịch chiều học viên với các ghi danh ACTIVE khác (bỏ qua lớp đang xét/chuyển đi). */
async function assertNoStudentScheduleConflict(
  tx: Tx,
  studentId: string,
  targetClass: { id: string; startDate: Date; endDate: Date; schedules?: Array<{ dayOfWeek: number; startTime: string; endTime: string }> },
  excludeEnrollmentId?: string,
): Promise<void> {
  const existing = await tx.enrollment.findMany({
    where: {
      studentId,
      status: 'ACTIVE',
      classId: { not: targetClass.id },
      ...(excludeEnrollmentId ? { id: { not: excludeEnrollmentId } } : {}),
    },
    select: {
      id: true,
      class: {
        select: {
          id: true, code: true, name: true, startDate: true, endDate: true,
          schedules: { select: { dayOfWeek: true, startTime: true, endTime: true } },
        },
      },
    },
  });
  if (existing.length === 0) return;

  const targetSchedules = targetClass.schedules ?? await tx.classSchedule.findMany({
    where: { classId: targetClass.id },
    select: { dayOfWeek: true, startTime: true, endTime: true },
  });
  const targetRangeValid = targetClass.startDate.getTime() <= targetClass.endDate.getTime();
  if (targetRangeValid) {
    for (const enrollment of existing) {
      const other = enrollment.class;
      const rangesOverlap = other.startDate.getTime() <= targetClass.endDate.getTime() && other.endDate.getTime() >= targetClass.startDate.getTime();
      if (!rangesOverlap) continue;
      for (const slot of targetSchedules) {
        const hit = other.schedules.find((otherSlot) =>
          otherSlot.dayOfWeek === slot.dayOfWeek &&
          overlaps(minutesOf(slot.startTime), minutesOf(slot.endTime), minutesOf(otherSlot.startTime), minutesOf(otherSlot.endTime)),
        );
        if (hit) {
          throw new AppError(409, 'STUDENT_SCHEDULE_CONFLICT', `Học viên đã có lịch học trùng với lớp ${other.code} vào thứ ${slot.dayOfWeek} lúc ${hit.startTime}–${hit.endTime}`);
        }
      }
    }
  }

  const targetSessions = await tx.classSession.findMany({
    where: { classId: targetClass.id, status: { not: 'CANCELLED' } },
    select: { sessionDate: true, startTime: true, endTime: true },
  });
  if (targetSessions.length > 0 && existing.length > 0) {
    const otherClassIds = [...new Set(existing.map((item) => item.class.id))];
    const otherSessions = await tx.classSession.findMany({
      where: { classId: { in: otherClassIds }, status: { not: 'CANCELLED' } },
      select: { classId: true, sessionDate: true, startTime: true, endTime: true, class: { select: { code: true } } },
    });
    for (const target of targetSessions) {
      const targetYmd = target.sessionDate.toISOString().slice(0, 10);
      const hit = otherSessions.find((other) =>
        other.sessionDate.toISOString().slice(0, 10) === targetYmd &&
        overlaps(minutesOf(target.startTime), minutesOf(target.endTime), minutesOf(other.startTime), minutesOf(other.endTime)),
      );
      if (hit) {
        throw new AppError(409, 'STUDENT_SCHEDULE_CONFLICT', `Học viên đã có buổi học ở lớp ${hit.class.code} trùng ngày ${targetYmd} lúc ${hit.startTime}–${hit.endTime}`);
      }
    }
  }
}

async function assertClassSeatAvailable(tx: Tx, classId: string, maxStudents: number): Promise<void> {
  const enrolled = await tx.enrollment.count({ where: { classId, status: { in: SEAT_HOLDING_ENROLLMENT_STATUSES } } });
  if (enrolled >= maxStudents) {
    throw new AppError(409, 'CLASS_FULL', 'Lớp học đã đủ sĩ số tối đa, không thể ghi danh thêm');
  }
}

async function loadEnrollmentRow(tx: Tx | typeof prisma, enrollmentId: string): Promise<EnrollmentRow> {
  const row = await tx.enrollment.findUnique({ where: { id: enrollmentId }, select: enrollmentSelect });
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy ghi danh');
  return row;
}
async function loadRequestRow(tx: Tx | typeof prisma, requestId: string): Promise<RequestRow> {
  const row = await tx.enrollmentRequest.findUnique({ where: { id: requestId }, select: requestSelect });
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy yêu cầu');
  return row;
}

export async function listEnrollmentOptions(ctx: AuthContext) {
  const branchId = isChainWide(ctx) ? null : ctx.branchId;
  if (!isChainWide(ctx) && !branchId) throw new AppError(403, 'FORBIDDEN', 'Tài khoản chưa được gán chi nhánh');
  const classes = await prisma.class.findMany({
    where: {
      status: { in: ENROLLABLE_CLASS_STATUSES },
      ...(branchId ? { branchId } : {}),
    },
    orderBy: [{ startDate: 'asc' }, { code: 'asc' }],
    select: {
      id: true, code: true, name: true, branchId: true, maxStudents: true, status: true, startDate: true, endDate: true,
      branch: { select: { id: true, code: true, name: true } },
      course: { select: { id: true, code: true, name: true, totalSessions: true, tuitionFee: true } },
      _count: { select: { enrollments: { where: { status: { in: SEAT_HOLDING_ENROLLMENT_STATUSES } } } } },
    },
  });
  return {
    isChainWide: isChainWide(ctx),
    defaultBranchId: ctx.branchId,
    classes: classes.map((row) => ({
      id: row.id, code: row.code, name: row.name, branchId: row.branchId, maxStudents: row.maxStudents, status: row.status,
      startDate: row.startDate.toISOString(), endDate: row.endDate.toISOString(), branch: row.branch, course: { ...row.course, tuitionFee: row.course.tuitionFee.toString() },
      enrolledCount: row._count.enrollments, remainingSeats: Math.max(0, row.maxStudents - row._count.enrollments),
    })),
  };
}

export async function listEnrollments(ctx: AuthContext, query: EnrollmentListQuery) {
  const staff = isStudentStaff(ctx);
  const requestedBranch = query.branchId ?? null;
  if (staff && !isChainWide(ctx)) {
    if (!ctx.branchId) throw new AppError(403, 'FORBIDDEN', 'Tài khoản chưa được gán chi nhánh');
    if (requestedBranch && requestedBranch !== ctx.branchId) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem ghi danh của chi nhánh khác');
  }
  const branchId = isChainWide(ctx) ? requestedBranch : ctx.branchId;
  const where: Prisma.EnrollmentWhereInput = {
    ...(staff ? {} : { student: { userId: ctx.id } }),
    ...(query.status ? { status: query.status } : {}),
    ...(query.classId ? { classId: query.classId } : {}),
    ...(query.studentId ? { studentId: query.studentId } : {}),
    ...(staff && branchId ? { class: { branchId } } : {}),
    ...(query.q && staff ? {
      OR: [
        { student: { studentCode: { contains: query.q, mode: 'insensitive' } } },
        { student: { user: { fullName: { contains: query.q, mode: 'insensitive' } } } },
        { student: { user: { phone: { contains: query.q } } } },
        { student: { user: { email: { contains: query.q, mode: 'insensitive' } } } },
        { class: { code: { contains: query.q, mode: 'insensitive' } } },
        { class: { name: { contains: query.q, mode: 'insensitive' } } },
      ],
    } : {}),
  };
  const orderBy: Prisma.EnrollmentOrderByWithRelationInput[] = [{ [query.sortBy]: query.sortOrder }, { id: 'desc' }];
  const [rows, total] = await prisma.$transaction([
    prisma.enrollment.findMany({ where, orderBy, skip: (query.page - 1) * query.limit, take: query.limit, select: enrollmentSelect }),
    prisma.enrollment.count({ where }),
  ]);
  return { enrollments: rows.map(enrollmentView), total };
}

export async function getEnrollment(ctx: AuthContext, enrollmentId: string) {
  assertUuid(enrollmentId, 'Không tìm thấy ghi danh');
  const row = await loadEnrollmentRow(prisma, enrollmentId);
  assertEnrollmentScope(ctx, row);
  return enrollmentView(row);
}

export async function createEnrollment(ctx: AuthContext, input: CreateEnrollmentInput, req: Request) {
  const meta = metaFromRequest(req);
  try {
    const result = await prisma.$transaction(async (tx) => {
      const initialClass = await tx.class.findUnique({ where: { id: input.classId }, select: { id: true, branchId: true } });
      if (!initialClass) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy lớp học');
      assertBranchAccess(ctx, initialClass.branchId, 'ghi danh vào lớp');

      // Khóa dòng Class trước khi đếm sĩ số để chống race 2 request cùng tranh suất cuối.
      await lockClassRow(tx, input.classId);
      const classRow = await tx.class.findUnique({
        where: { id: input.classId },
        select: {
          ...classBriefSelect,
          course: { select: { id: true, code: true, name: true, track: true, levelFrom: true, levelTo: true, totalSessions: true, tuitionFee: true, isActive: true } },
          branch: { select: { id: true, code: true, name: true, isActive: true } },
        },
      });
      if (!classRow) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy lớp học');
      if (!ENROLLABLE_CLASS_STATUSES.includes(classRow.status as 'OPEN' | 'ONGOING')) {
        throw new AppError(409, 'CLASS_NOT_ENROLLABLE', 'Lớp học không ở trạng thái đang mở để ghi danh');
      }
      if (!classRow.course.isActive) throw new AppError(409, 'COURSE_INACTIVE', 'Khóa học đã tắt kích hoạt');
      if (!classRow.branch.isActive) throw new AppError(409, 'BRANCH_INACTIVE', 'Chi nhánh đang ngừng hoạt động');

      let student: StudentListRow;
      let lead: { id: string; fullName: string; phone: string; email: string | null; branchId: string | null; status: string } | null = null;

      if (input.studentId) {
        const profile = await tx.studentProfile.findUnique({
          where: { id: input.studentId },
          select: { ...({} as Record<string, never>), id: true, userId: true, status: true, user: { select: { branchId: true } } },
        });
        if (!profile) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy học viên');
        const profileBranch = profile.user.branchId;
        if (!isChainWide(ctx) && ctx.branchId !== profileBranch && ctx.id !== profile.userId) {
          throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền ghi danh học viên ngoài phạm vi chi nhánh');
        }
        if (profileBranch && profileBranch !== classRow.branchId) {
          throw new AppError(403, 'FORBIDDEN', 'Học viên thuộc chi nhánh khác với lớp học này');
        }
        await lockStudentRow(tx, profile.id);
        const fullStudent = await tx.studentProfile.findUnique({ where: { id: profile.id }, select: {
          id: true, studentCode: true, dateOfBirth: true, gender: true, address: true, currentLevel: true,
          parentName: true, parentPhone: true, parentEmail: true, emergencyContact: true, status: true, joinedAt: true,
          user: { select: { id: true, fullName: true, email: true, phone: true, branchId: true, status: true, branch: { select: { id: true, code: true, name: true } } } },
          _count: { select: { enrollments: true } },
        } });
        if (!fullStudent) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy học viên');
        if (fullStudent.status === 'DROPPED' || fullStudent.status === 'GRADUATED') {
          throw new AppError(409, 'STUDENT_NOT_ACTIVE', 'Học viên đã nghỉ hoặc tốt nghiệp, không thể ghi danh mới');
        }
        student = fullStudent;
      } else {
        const leadRow = await tx.lead.findUnique({ where: { id: input.leadId as string }, select: { id: true, fullName: true, phone: true, email: true, branchId: true, status: true } });
        if (!leadRow) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy Lead');
        if (!isChainWide(ctx)) {
          if (!ctx.branchId || leadRow.branchId !== ctx.branchId) {
            throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền chuyển Lead ngoài phạm vi chi nhánh');
          }
        }
        if (leadRow.branchId && leadRow.branchId !== classRow.branchId) {
          throw new AppError(409, 'LEAD_BRANCH_MISMATCH', 'Lead thuộc chi nhánh khác với lớp học này; hãy đổi chi nhánh Lead trước khi ghi danh');
        }
        const ensured = await ensureStudentForLeadInTx(tx, leadRow, classRow.branchId, meta, ctx.id);
        await lockStudentRow(tx, ensured.profile.id);
        student = ensured.profile;
        lead = leadRow;
      }

      const existing = await tx.enrollment.findUnique({ where: { studentId_classId: { studentId: student.id, classId: classRow.id } }, select: { id: true, status: true } });
      if (existing) throw new AppError(409, 'ALREADY_ENROLLED', 'Học viên đã có ghi danh trong lớp này');

      await assertClassSeatAvailable(tx, classRow.id, classRow.maxStudents);
      const classSchedules = await tx.classSchedule.findMany({ where: { classId: classRow.id }, select: { dayOfWeek: true, startTime: true, endTime: true } });
      await assertNoStudentScheduleConflict(tx, student.id, { id: classRow.id, startDate: classRow.startDate, endDate: classRow.endDate, schedules: classSchedules });

      const tuitionBase = classRow.course.tuitionFee;
      let discountAmount = new Prisma.Decimal(0);
      let finalTuition = tuitionBase;
      let voucherId: string | null = null;
      let voucherResult: Awaited<ReturnType<typeof applyVoucherInTx>> | null = null;
      if (input.voucherCode) {
        voucherResult = await applyVoucherInTx(tx, {
          code: input.voucherCode,
          subtotal: tuitionBase,
          branchId: classRow.branchId,
          courseId: classRow.courseId,
        }, new Date());
        discountAmount = new Prisma.Decimal(voucherResult.discountAmount);
        finalTuition = new Prisma.Decimal(voucherResult.finalAmount);
        voucherId = voucherResult.voucher.id;
      }

      const created = await tx.enrollment.create({
        data: {
          studentId: student.id,
          classId: classRow.id,
          tuitionBase,
          discountAmount,
          finalTuition,
          sessionsBought: classRow.course.totalSessions,
          status: 'ACTIVE',
          note: input.note ?? (lead ? `Ghi danh từ Lead ${lead.fullName}` : null),
        },
        select: { id: true },
      });

      const invoice = await tx.invoice.create({
        data: {
          invoiceNumber: invoiceNumber(),
          branchId: classRow.branchId,
          enrollmentId: created.id,
          voucherId,
          subtotal: tuitionBase,
          discountAmount,
          totalAmount: finalTuition,
          dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
          status: 'UNPAID',
          note: lead ? `Học phí ghi danh từ Lead ${lead.fullName}` : 'Học phí ghi danh khóa học',
        },
        select: { id: true, invoiceNumber: true, totalAmount: true, status: true },
      });

      if (lead) {
        const now = new Date();
        await tx.lead.update({
          where: { id: lead.id },
          data: {
            status: 'ENROLLED',
            convertedAt: lead.status === 'ENROLLED' ? undefined : now,
            ...(lead.branchId === null ? { branchId: classRow.branchId } : {}),
          },
        });
        await tx.leadActivity.create({
          data: {
            leadId: lead.id,
            authorId: ctx.id,
            type: 'STATUS_CHANGE',
            content: `Chuyển trạng thái sang Đã ghi danh (${lead.status} → ENROLLED) khi ghi danh lớp ${classRow.code}.`,
          },
        });
        await auditInTx(tx, ctx.id, 'LEAD_STATUS_CHANGED', 'Lead', lead.id, { status: lead.status }, { status: 'ENROLLED', enrollmentId: created.id, classId: classRow.id }, meta);
      }

      if (voucherResult) {
        const newUsed = voucherResult.voucher.usageLimit - voucherResult.remainingUses;
        await auditInTx(tx, ctx.id, 'VOUCHER_REDEEMED', 'Voucher', voucherResult.voucher.id,
          { usedCount: newUsed - 1 },
          { usedCount: newUsed, code: voucherResult.voucher.code, subtotal: voucherResult.subtotal, discountAmount: voucherResult.discountAmount, finalAmount: voucherResult.finalAmount, branchId: classRow.branchId, courseId: classRow.courseId, enrollmentId: created.id }, meta);
      }

      await auditInTx(tx, ctx.id, 'ENROLLMENT_CREATED', 'Enrollment', created.id, undefined, {
        studentId: student.id, studentCode: student.studentCode, classId: classRow.id, classCode: classRow.code,
        tuitionBase: tuitionBase.toString(), discountAmount: discountAmount.toString(), finalTuition: finalTuition.toString(),
        sessionsBought: classRow.course.totalSessions, voucherId, invoiceId: invoice.id, invoiceNumber: invoice.invoiceNumber,
        ...(lead ? { leadId: lead.id } : {}),
      }, meta);
      await auditInTx(tx, ctx.id, 'INVOICE_CREATED', 'Invoice', invoice.id, undefined, {
        invoiceNumber: invoice.invoiceNumber, enrollmentId: created.id, branchId: classRow.branchId,
        subtotal: tuitionBase.toString(), discountAmount: discountAmount.toString(), totalAmount: invoice.totalAmount.toString(), status: invoice.status,
      }, meta);

      const enrollment = await loadEnrollmentRow(tx, created.id);
      return { enrollment: enrollmentView(enrollment) };
    });

    return result;
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (isP2034(error)) throw new AppError(409, 'ENROLLMENT_CONFLICT', 'Dữ liệu ghi danh vừa thay đổi đồng thời, vui lòng thử lại');
    if (isP2002(error)) throw new AppError(409, 'ALREADY_ENROLLED', 'Học viên đã có ghi danh trong lớp này');
    throw error;
  }
}

function computeTransferValues(
  oldEnrollment: { finalTuition: Prisma.Decimal; sessionsBought: number; sessionsUsed: number },
  targetCourse: { tuitionFee: Prisma.Decimal; totalSessions: number },
) {
  const remainingSessions = remainingOf(oldEnrollment);
  const oldDenominator = oldEnrollment.sessionsBought > 0 ? oldEnrollment.sessionsBought : 1;
  const oldRemainingValue = roundVnd(oldEnrollment.finalTuition.mul(remainingSessions).div(oldDenominator));
  const targetDenominator = targetCourse.totalSessions > 0 ? targetCourse.totalSessions : 1;
  const newRemainingValue = roundVnd(targetCourse.tuitionFee.mul(remainingSessions).div(targetDenominator));
  const feeAdjustment = newRemainingValue.minus(oldRemainingValue);
  return { remainingSessions, oldRemainingValue, newRemainingValue, feeAdjustment };
}

export async function listEnrollmentRequests(ctx: AuthContext, query: RequestListQuery) {
  const staff = isStudentStaff(ctx);
  const requestedBranch = query.branchId ?? null;
  if (staff && !isChainWide(ctx)) {
    if (!ctx.branchId) throw new AppError(403, 'FORBIDDEN', 'Tài khoản chưa được gán chi nhánh');
    if (requestedBranch && requestedBranch !== ctx.branchId) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem yêu cầu của chi nhánh khác');
  }
  const branchId = isChainWide(ctx) ? requestedBranch : ctx.branchId;
  const where: Prisma.EnrollmentRequestWhereInput = {
    ...(staff ? {} : { enrollment: { student: { userId: ctx.id } } }),
    ...(query.status ? { status: query.status } : {}),
    ...(query.type ? { type: query.type } : {}),
    ...(query.enrollmentId ? { enrollmentId: query.enrollmentId } : {}),
    ...(staff && branchId ? { enrollment: { class: { branchId } } } : {}),
    ...(query.q && staff ? {
      OR: [
        { reason: { contains: query.q, mode: 'insensitive' } },
        { enrollment: { student: { studentCode: { contains: query.q, mode: 'insensitive' } } } },
        { enrollment: { student: { user: { fullName: { contains: query.q, mode: 'insensitive' } } } } },
        { enrollment: { class: { code: { contains: query.q, mode: 'insensitive' } } } },
      ],
    } : {}),
  };
  const orderBy: Prisma.EnrollmentRequestOrderByWithRelationInput[] = [{ [query.sortBy]: query.sortOrder }, { id: 'desc' }];
  const [rows, total] = await prisma.$transaction([
    prisma.enrollmentRequest.findMany({ where, orderBy, skip: (query.page - 1) * query.limit, take: query.limit, select: requestSelect }),
    prisma.enrollmentRequest.count({ where }),
  ]);
  return { requests: rows.map(requestView), total };
}

export async function getEnrollmentRequest(ctx: AuthContext, requestId: string) {
  assertUuid(requestId, 'Không tìm thấy yêu cầu');
  const row = await loadRequestRow(prisma, requestId);
  assertEnrollmentScope(ctx, row.enrollment);
  return requestView(row);
}

export async function createEnrollmentRequest(ctx: AuthContext, enrollmentId: string, input: CreateRequestInput, req: Request) {
  assertUuid(enrollmentId, 'Không tìm thấy ghi danh');
  const meta = metaFromRequest(req);
  try {
    return await prisma.$transaction(async (tx) => {
      await lockEnrollmentRow(tx, enrollmentId);
      const enrollment = await tx.enrollment.findUnique({
        where: { id: enrollmentId },
        select: {
          id: true, studentId: true, classId: true, status: true, sessionsBought: true, sessionsUsed: true, finalTuition: true,
          student: { select: { id: true, user: { select: { id: true, branchId: true } } } },
          class: { select: classBriefSelect },
        },
      });
      if (!enrollment) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy ghi danh');
      assertBranchAccess(ctx, enrollment.class.branchId, 'gửi yêu cầu cho');
      if (enrollment.status !== 'ACTIVE') {
        throw new AppError(409, 'ENROLLMENT_NOT_ACTIVE', 'Chỉ ghi danh đang ACTIVE mới được tạo yêu cầu bảo lưu, chuyển lớp hoặc học bù');
      }
      const pending = await tx.enrollmentRequest.findFirst({
        where: { enrollmentId, status: { in: PENDING_REQUEST_STATUSES } },
        select: { id: true, type: true, status: true },
      });
      if (pending) throw new AppError(409, 'REQUEST_PENDING', 'Ghi danh này đang có một yêu cầu chờ duyệt');

      const remainingSessions = remainingOf(enrollment);
      let toClassId: string | null = null;
      let feeAdjustment = new Prisma.Decimal(0);
      let effectiveDate: Date | null = input.effectiveDate ? new Date(input.effectiveDate) : null;
      let toClass: { id: string; branchId: string; status: string; startDate: Date; endDate: Date; course: { tuitionFee: Prisma.Decimal; totalSessions: number } } | null = null;

      if (input.toClassId) {
        if (input.toClassId === enrollment.classId) throw new AppError(400, 'VALIDATION_ERROR', 'Lớp đích phải khác lớp hiện tại', [{ field: 'toClassId', message: 'Chọn lớp khác lớp hiện tại' }]);
        const target = await tx.class.findUnique({
          where: { id: input.toClassId },
          select: { id: true, code: true, branchId: true, status: true, startDate: true, endDate: true, maxStudents: true, course: { select: { id: true, tuitionFee: true, totalSessions: true } } },
        });
        if (!target) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy lớp đích');
        assertBranchAccess(ctx, target.branchId, 'chuyển lớp sang');
        if (!ENROLLABLE_CLASS_STATUSES.includes(target.status as 'OPEN' | 'ONGOING')) {
          throw new AppError(409, 'TARGET_CLASS_NOT_ENROLLABLE', 'Lớp đích không ở trạng thái đang mở để nhận học viên');
        }
        const existingTarget = await tx.enrollment.findUnique({ where: { studentId_classId: { studentId: enrollment.studentId, classId: target.id } }, select: { id: true } });
        if (existingTarget) throw new AppError(409, 'ALREADY_ENROLLED', 'Học viên đã có ghi danh trong lớp đích');
        toClassId = target.id;
        toClass = target;
        if (input.type === 'TRANSFER') {
          const values = computeTransferValues(enrollment, target.course);
          feeAdjustment = values.feeAdjustment;
        }
      }

      if (input.type === 'MAKEUP' && effectiveDate && effectiveDate.getTime() <= Date.now()) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Ngày học bù phải ở tương lai', [{ field: 'effectiveDate', message: 'Chọn thời điểm trong tương lai' }]);
      }
      if (input.type === 'TRANSFER' && toClass) {
        // Kiểm tra sớm ở bước tạo yêu cầu để trả lỗi rõ ràng; vẫn kiểm tra lại khi duyệt.
        await assertNoStudentScheduleConflict(tx, enrollment.studentId, toClass, enrollment.id);
      }

      const created = await tx.enrollmentRequest.create({
        data: {
          enrollmentId: enrollment.id,
          type: input.type,
          status: 'SUBMITTED',
          fromClassId: enrollment.classId,
          toClassId,
          reason: input.reason,
          remainingSessions,
          feeAdjustment,
          effectiveDate: input.type === 'MAKEUP' ? effectiveDate : null,
          createdById: ctx.id,
        },
        select: { id: true },
      });
      await auditInTx(tx, ctx.id, 'ENROLLMENT_REQUEST_CREATED', 'EnrollmentRequest', created.id, undefined, {
        enrollmentId: enrollment.id, type: input.type, fromClassId: enrollment.classId, toClassId,
        reason: input.reason, remainingSessions, feeAdjustment: feeAdjustment.toString(), effectiveDate: effectiveDate?.toISOString() ?? null,
      }, meta);
      const row = await loadRequestRow(tx, created.id);
      return requestView(row);
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (isP2002(error)) throw new AppError(409, 'REQUEST_PENDING', 'Ghi danh này đang có một yêu cầu chờ duyệt');
    throw error;
  }
}

async function validateTransferTargetForReview(
  tx: Tx,
  enrollmentId: string,
  studentId: string,
  fromClassId: string,
  toClassId: string,
  ctx: AuthContext,
): Promise<void> {
  const target = await tx.class.findUnique({
    where: { id: toClassId },
    select: { id: true, code: true, status: true, branchId: true, startDate: true, endDate: true, maxStudents: true, course: { select: { id: true, totalSessions: true, tuitionFee: true } } },
  });
  if (!target) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy lớp đích');
  assertBranchAccess(ctx, target.branchId, 'duyệt chuyển lớp sang');
  if (!ENROLLABLE_CLASS_STATUSES.includes(target.status as 'OPEN' | 'ONGOING')) {
    throw new AppError(409, 'TARGET_CLASS_NOT_ENROLLABLE', 'Lớp đích không ở trạng thái đang mở để nhận học viên');
  }
  const existing = await tx.enrollment.findUnique({ where: { studentId_classId: { studentId, classId: target.id } }, select: { id: true } });
  if (existing) throw new AppError(409, 'ALREADY_ENROLLED', 'Học viên đã có ghi danh trong lớp đích');
  await assertClassSeatAvailable(tx, target.id, target.maxStudents);
  await assertNoStudentScheduleConflict(tx, studentId, target, enrollmentId);
  void fromClassId;
}

export async function reviewEnrollmentRequest(ctx: AuthContext, requestId: string, input: ReviewRequestInput, req: Request) {
  assertUuid(requestId, 'Không tìm thấy yêu cầu');
  const meta = metaFromRequest(req);
  try {
    return await prisma.$transaction(async (tx) => {
      await lockRequestRow(tx, requestId);
      const current = await tx.enrollmentRequest.findUnique({
        where: { id: requestId },
        select: { ...requestSelect, enrollment: { select: { id: true, studentId: true, classId: true, status: true, sessionsBought: true, sessionsUsed: true, finalTuition: true, student: { select: { user: { select: { id: true, branchId: true } } } }, class: { select: { id: true, branchId: true, course: { select: { tuitionFee: true, totalSessions: true } } } } } } },
      });
      if (!current) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy yêu cầu');
      assertBranchAccess(ctx, current.enrollment.class.branchId, 'duyệt yêu cầu của');
      if (current.status !== 'SUBMITTED') {
        throw new AppError(409, 'REQUEST_STATUS_INVALID', 'Chỉ yêu cầu đang SUBMITTED mới cần duyệt bước 1');
      }
      if (input.decision === 'REJECT') {
        const updated = await tx.enrollmentRequest.update({
          where: { id: requestId },
          data: { status: 'REJECTED', reviewedById: ctx.id, reviewedAt: new Date(), decisionNote: input.note ?? 'Bị từ chối ở bước duyệt 1' },
          select: requestSelect,
        });
        await auditInTx(tx, ctx.id, 'ENROLLMENT_REQUEST_REVIEWED', 'EnrollmentRequest', requestId, { status: current.status }, { status: updated.status, decision: 'REJECT', note: input.note ?? null }, meta);
        return requestView(updated);
      }
      if (current.type === 'TRANSFER') {
        if (!current.toClassId) throw new AppError(400, 'VALIDATION_ERROR', 'Yêu cầu chuyển lớp thiếu lớp đích');
        await validateTransferTargetForReview(tx, current.enrollment.id, current.enrollment.studentId, current.enrollment.classId, current.toClassId, ctx);
        const targetCourse = await tx.class.findUnique({ where: { id: current.toClassId }, select: { course: { select: { tuitionFee: true, totalSessions: true } } } });
        if (targetCourse) {
          const values = computeTransferValues(current.enrollment, targetCourse.course);
          await tx.enrollmentRequest.update({ where: { id: requestId }, data: { remainingSessions: values.remainingSessions, feeAdjustment: values.feeAdjustment } });
        }
      } else if (current.type === 'RESERVE' || current.type === 'DROP' || current.type === 'MAKEUP') {
        await tx.enrollmentRequest.update({ where: { id: requestId }, data: { remainingSessions: remainingOf(current.enrollment) } });
      }
      const updated = await tx.enrollmentRequest.update({
        where: { id: requestId },
        data: { status: 'MANAGER_REVIEWED', reviewedById: ctx.id, reviewedAt: new Date(), decisionNote: input.note ?? null },
        select: requestSelect,
      });
      await auditInTx(tx, ctx.id, 'ENROLLMENT_REQUEST_REVIEWED', 'EnrollmentRequest', requestId, { status: current.status }, {
        status: updated.status, decision: 'REVIEW', note: input.note ?? null, remainingSessions: updated.remainingSessions, feeAdjustment: updated.feeAdjustment.toString(),
      }, meta);
      return requestView(updated);
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (isP2034(error)) throw new AppError(409, 'REQUEST_CONFLICT', 'Yêu cầu vừa thay đổi đồng thời, vui lòng tải lại và thử lại');
    throw error;
  }
}

export async function approveEnrollmentRequest(ctx: AuthContext, requestId: string, input: ApproveRequestInput, req: Request) {
  assertUuid(requestId, 'Không tìm thấy yêu cầu');
  const meta = metaFromRequest(req);
  try {
    return await prisma.$transaction(async (tx) => {
      await lockRequestRow(tx, requestId);
      const current = await tx.enrollmentRequest.findUnique({
        where: { id: requestId },
        select: {
          ...requestSelect,
          enrollment: {
            select: {
              id: true, studentId: true, classId: true, status: true, sessionsBought: true, sessionsUsed: true,
              finalTuition: true, class: { select: { id: true, code: true, branchId: true } },
              student: { select: { id: true, user: { select: { id: true, branchId: true } } } },
            },
          },
        },
      });
      if (!current) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy yêu cầu');
      assertBranchAccess(ctx, current.enrollment.class.branchId, 'duyệt yêu cầu của');
      if (current.status !== 'MANAGER_REVIEWED') {
        throw new AppError(409, 'REQUEST_STATUS_INVALID', 'Yêu cầu phải qua bước duyệt 1 (MANAGER_REVIEWED) trước khi quyết định cuối');
      }
      const now = new Date();
      if (input.decision === 'REJECT') {
        const updated = await tx.enrollmentRequest.update({
          where: { id: requestId },
          data: { status: 'REJECTED', approvedById: ctx.id, approvedAt: now, decisionNote: input.note ?? 'Bị từ chối ở bước duyệt cuối' },
          select: requestSelect,
        });
        await auditInTx(tx, ctx.id, 'ENROLLMENT_REQUEST_APPROVED', 'EnrollmentRequest', requestId, { status: current.status }, { status: updated.status, decision: 'REJECT', note: input.note ?? null }, meta);
        return { request: requestView(updated), enrollment: null, invoice: null };
      }

      let newEnrollmentId: string | null = null;
      let invoicePayload: { id: string; invoiceNumber: string; totalAmount: string } | null = null;

      if (current.type === 'TRANSFER') {
        if (!current.toClassId) throw new AppError(400, 'VALIDATION_ERROR', 'Yêu cầu chuyển lớp thiếu lớp đích');
        await lockClassRow(tx, current.toClassId);
        const target = await tx.class.findUnique({
          where: { id: current.toClassId },
          select: { id: true, code: true, name: true, branchId: true, status: true, startDate: true, endDate: true, maxStudents: true, course: { select: { id: true, code: true, totalSessions: true, tuitionFee: true } } },
        });
        if (!target) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy lớp đích');
        assertBranchAccess(ctx, target.branchId, 'duyệt chuyển lớp sang');
        if (!ENROLLABLE_CLASS_STATUSES.includes(target.status as 'OPEN' | 'ONGOING')) {
          throw new AppError(409, 'TARGET_CLASS_NOT_ENROLLABLE', 'Lớp đích không ở trạng thái đang mở để nhận học viên');
        }
        if (current.enrollment.status !== 'ACTIVE') {
          throw new AppError(409, 'ENROLLMENT_NOT_ACTIVE', 'Ghi danh nguồn không còn ACTIVE, không thể chuyển lớp');
        }
        await lockStudentRow(tx, current.enrollment.studentId);
        const existingTarget = await tx.enrollment.findUnique({ where: { studentId_classId: { studentId: current.enrollment.studentId, classId: target.id } }, select: { id: true } });
        if (existingTarget) throw new AppError(409, 'ALREADY_ENROLLED', 'Học viên đã có ghi danh trong lớp đích');
        await assertClassSeatAvailable(tx, target.id, target.maxStudents);
        await assertNoStudentScheduleConflict(tx, current.enrollment.studentId, target, current.enrollment.id);
        const values = computeTransferValues(current.enrollment, target.course);
        if (values.remainingSessions <= 0) {
          throw new AppError(409, 'NO_REMAINING_SESSIONS', 'Ghi danh không còn buổi học để chuyển sang lớp mới');
        }

        await tx.enrollment.update({ where: { id: current.enrollment.id }, data: { status: 'TRANSFERRED', note: `${current.enrollment.class.code} → ${target.code} (yêu cầu ${requestId})` } });
        const oldInvoices = await tx.invoice.findMany({
          where: { enrollmentId: current.enrollment.id, status: { in: ['UNPAID', 'PARTIAL', 'OVERDUE'] } },
          select: { id: true, note: true },
        });
        for (const oldInvoice of oldInvoices) {
          await tx.invoice.update({
            where: { id: oldInvoice.id },
            data: { status: 'CANCELLED', note: `${oldInvoice.note ? `${oldInvoice.note} · ` : ''}Hủy do chuyển lớp sang ${target.code} (yêu cầu ${requestId})` },
          });
        }
        const newEnrollment = await tx.enrollment.create({
          data: {
            studentId: current.enrollment.studentId,
            classId: target.id,
            tuitionBase: values.newRemainingValue,
            discountAmount: new Prisma.Decimal(0),
            finalTuition: values.newRemainingValue,
            sessionsBought: values.remainingSessions,
            sessionsUsed: 0,
            status: 'ACTIVE',
            note: `Chuyển từ lớp ${current.enrollment.class.code}; còn ${values.remainingSessions} buổi`,
          },
          select: { id: true },
        });
        newEnrollmentId = newEnrollment.id;
        const invoice = await tx.invoice.create({
          data: {
            invoiceNumber: invoiceNumber(),
            branchId: target.branchId,
            enrollmentId: newEnrollment.id,
            subtotal: values.newRemainingValue,
            discountAmount: new Prisma.Decimal(0),
            totalAmount: values.newRemainingValue,
            dueDate: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
            status: 'UNPAID',
            note: `Chuyển lớp từ ${current.enrollment.class.code} sang ${target.code}; chênh lệch học phí ${values.feeAdjustment.toFixed(0)}₫`,
          },
          select: { id: true, invoiceNumber: true, totalAmount: true },
        });
        invoicePayload = { id: invoice.id, invoiceNumber: invoice.invoiceNumber, totalAmount: invoice.totalAmount.toString() };
        await auditInTx(tx, ctx.id, 'ENROLLMENT_TRANSFERRED', 'Enrollment', current.enrollment.id,
          { status: current.enrollment.status, classId: current.enrollment.classId },
          { status: 'TRANSFERRED', fromClassId: current.enrollment.classId, toClassId: target.id, newEnrollmentId: newEnrollment.id, remainingSessions: values.remainingSessions, oldRemainingValue: values.oldRemainingValue.toString(), newRemainingValue: values.newRemainingValue.toString(), feeAdjustment: values.feeAdjustment.toString(), cancelledInvoiceIds: oldInvoices.map((item) => item.id) }, meta);
        await auditInTx(tx, ctx.id, 'ENROLLMENT_CREATED', 'Enrollment', newEnrollment.id, undefined, {
          studentId: current.enrollment.studentId, classId: target.id, source: 'TRANSFER', requestId,
          tuitionBase: values.newRemainingValue.toString(), finalTuition: values.newRemainingValue.toString(), sessionsBought: values.remainingSessions, invoiceId: invoice.id,
        }, meta);
        await auditInTx(tx, ctx.id, 'INVOICE_CREATED', 'Invoice', invoice.id, undefined, { invoiceNumber: invoice.invoiceNumber, enrollmentId: newEnrollment.id, totalAmount: invoice.totalAmount.toString(), source: 'TRANSFER' }, meta);
        const updatedRequest = await tx.enrollmentRequest.update({
          where: { id: requestId },
          data: { status: 'APPROVED', remainingSessions: values.remainingSessions, feeAdjustment: values.feeAdjustment, approvedById: ctx.id, approvedAt: now, decisionNote: input.note ?? null },
          select: requestSelect,
        });
        await auditInTx(tx, ctx.id, 'ENROLLMENT_REQUEST_APPROVED', 'EnrollmentRequest', requestId, { status: current.status }, {
          status: updatedRequest.status, type: current.type, remainingSessions: values.remainingSessions, feeAdjustment: values.feeAdjustment.toString(), newEnrollmentId, invoiceId: invoice.id,
        }, meta);
        return { request: requestView(updatedRequest), enrollment: enrollmentView(await loadEnrollmentRow(tx, newEnrollment.id)), invoice: invoicePayload };
      }

      if (current.type === 'RESERVE') {
        if (current.enrollment.status !== 'ACTIVE') throw new AppError(409, 'ENROLLMENT_NOT_ACTIVE', 'Chỉ ghi danh ACTIVE mới bảo lưu được');
        const remaining = remainingOf(current.enrollment);
        await tx.enrollment.update({ where: { id: current.enrollment.id }, data: { status: 'RESERVED' } });
        const otherActive = await tx.enrollment.count({ where: { studentId: current.enrollment.studentId, id: { not: current.enrollment.id }, status: { in: ['ACTIVE', 'RESERVED'] } } });
        if (otherActive === 0) await tx.studentProfile.update({ where: { id: current.enrollment.studentId }, data: { status: 'RESERVED' } });
        await auditInTx(tx, ctx.id, 'ENROLLMENT_RESERVED', 'Enrollment', current.enrollment.id, { status: 'ACTIVE' }, { status: 'RESERVED', remainingSessions: remaining, requestId }, meta);
        const updatedRequest = await tx.enrollmentRequest.update({
          where: { id: requestId },
          data: { status: 'APPROVED', remainingSessions: remaining, approvedById: ctx.id, approvedAt: now, decisionNote: input.note ?? null },
          select: requestSelect,
        });
        await auditInTx(tx, ctx.id, 'ENROLLMENT_REQUEST_APPROVED', 'EnrollmentRequest', requestId, { status: current.status }, { status: 'APPROVED', type: 'RESERVE', remainingSessions: remaining }, meta);
        return { request: requestView(updatedRequest), enrollment: enrollmentView(await loadEnrollmentRow(tx, current.enrollment.id)), invoice: null };
      }

      if (current.type === 'DROP') {
        if (current.enrollment.status !== 'ACTIVE' && current.enrollment.status !== 'RESERVED') throw new AppError(409, 'ENROLLMENT_NOT_ACTIVE', 'Ghi danh không còn hiệu lực để nghỉ học');
        const remaining = remainingOf(current.enrollment);
        await tx.enrollment.update({ where: { id: current.enrollment.id }, data: { status: 'DROPPED' } });
        const otherActive = await tx.enrollment.count({ where: { studentId: current.enrollment.studentId, id: { not: current.enrollment.id }, status: { in: ['ACTIVE', 'RESERVED'] } } });
        if (otherActive === 0) await tx.studentProfile.update({ where: { id: current.enrollment.studentId }, data: { status: 'DROPPED' } });
        await auditInTx(tx, ctx.id, 'ENROLLMENT_DROPPED', 'Enrollment', current.enrollment.id, { status: current.enrollment.status }, { status: 'DROPPED', remainingSessions: remaining, requestId }, meta);
        const updatedRequest = await tx.enrollmentRequest.update({
          where: { id: requestId },
          data: { status: 'APPROVED', remainingSessions: remaining, approvedById: ctx.id, approvedAt: now, decisionNote: input.note ?? null },
          select: requestSelect,
        });
        await auditInTx(tx, ctx.id, 'ENROLLMENT_REQUEST_APPROVED', 'EnrollmentRequest', requestId, { status: current.status }, { status: 'APPROVED', type: 'DROP', remainingSessions: remaining }, meta);
        return { request: requestView(updatedRequest), enrollment: enrollmentView(await loadEnrollmentRow(tx, current.enrollment.id)), invoice: null };
      }

      // MAKEUP: lưu xác nhận học bù, không đổi sĩ số/lớp ghi danh gốc.
      if (current.enrollment.status !== 'ACTIVE') throw new AppError(409, 'ENROLLMENT_NOT_ACTIVE', 'Ghi danh không còn ACTIVE, không thể duyệt học bù');
      const remaining = remainingOf(current.enrollment);
      const updatedRequest = await tx.enrollmentRequest.update({
        where: { id: requestId },
        data: { status: 'APPROVED', remainingSessions: remaining, approvedById: ctx.id, approvedAt: now, decisionNote: input.note ?? null },
        select: requestSelect,
      });
      await auditInTx(tx, ctx.id, 'ENROLLMENT_MAKEUP_APPROVED', 'EnrollmentRequest', requestId, { status: current.status }, {
        status: 'APPROVED', type: 'MAKEUP', remainingSessions: remaining, toClassId: current.toClassId, effectiveDate: current.effectiveDate?.toISOString() ?? null,
      }, meta);
      await auditInTx(tx, ctx.id, 'ENROLLMENT_REQUEST_APPROVED', 'EnrollmentRequest', requestId, { status: current.status }, { status: 'APPROVED', type: 'MAKEUP', remainingSessions: remaining }, meta);
      return { request: requestView(updatedRequest), enrollment: enrollmentView(await loadEnrollmentRow(tx, current.enrollment.id)), invoice: null };
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (isP2034(error)) throw new AppError(409, 'ENROLLMENT_CONFLICT', 'Dữ liệu vừa thay đổi đồng thời, vui lòng tải lại và thử lại');
    if (isP2002(error)) throw new AppError(409, 'ALREADY_ENROLLED', 'Học viên đã có ghi danh trong lớp đích');
    throw error;
  }
}

export { studentName, studentView };
