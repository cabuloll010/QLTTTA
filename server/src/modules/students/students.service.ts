import bcrypt from 'bcrypt';
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import type { Request } from 'express';
import { prisma } from '../../config/prisma';
import type { AuthContext } from '../../middlewares/auth';
import { AppError } from '../../utils/apiResponse';
import { metaFromRequest, type AuditMeta } from '../audit/audit.service';
import type { CreateStudentInput, StudentListQuery, UpdateStudentInput } from './students.schema';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Tx = Prisma.TransactionClient;

const studentListSelect = {
  id: true, studentCode: true, dateOfBirth: true, gender: true, address: true,
  currentLevel: true, parentName: true, parentPhone: true, parentEmail: true,
  emergencyContact: true, status: true, joinedAt: true,
  user: { select: { id: true, fullName: true, email: true, phone: true, branchId: true, status: true, branch: { select: { id: true, code: true, name: true } } } },
  _count: { select: { enrollments: true } },
} as const;

const studentDetailSelect = {
  ...studentListSelect,
  enrollments: {
    orderBy: { enrolledAt: 'desc' as const },
    select: {
      id: true, status: true, enrolledAt: true, tuitionBase: true, discountAmount: true,
      finalTuition: true, sessionsBought: true, sessionsUsed: true, note: true, updatedAt: true,
      class: {
        select: {
          id: true, code: true, name: true, status: true, startDate: true, endDate: true,
          branch: { select: { id: true, code: true, name: true } },
          course: { select: { id: true, code: true, name: true, track: true, levelFrom: true, levelTo: true, totalSessions: true } },
        },
      },
      invoices: {
        orderBy: { createdAt: 'desc' as const },
        select: { id: true, invoiceNumber: true, subtotal: true, discountAmount: true, totalAmount: true, paidAmount: true, dueDate: true, status: true },
      },
      requests: {
        orderBy: { createdAt: 'desc' as const },
        select: { id: true, type: true, status: true, reason: true, remainingSessions: true, feeAdjustment: true, createdAt: true, reviewedAt: true, approvedAt: true, decisionNote: true },
      },
    },
  },
} as const;

export type StudentListRow = Prisma.StudentProfileGetPayload<{ select: typeof studentListSelect }>;
type StudentDetailRow = Prisma.StudentProfileGetPayload<{ select: typeof studentDetailSelect }>;
type EnrollmentDetail = StudentDetailRow['enrollments'][number];

export function isChainWide(ctx: AuthContext): boolean { return ctx.permissions.has('system.manage'); }
export function isStudentStaff(ctx: AuthContext): boolean {
  return isChainWide(ctx) || ctx.permissions.has('enrollment.create') || ctx.permissions.has('enrollment.approve') || ctx.permissions.has('crm.view') || ctx.permissions.has('class.manage');
}
function assertUuid(value: string, message: string): void { if (!UUID_RE.test(value)) throw new AppError(404, 'NOT_FOUND', message); }
function isP2002(error: unknown): boolean { return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002'; }
function iso(value: Date | null): string | null { return value?.toISOString() ?? null; }
function assertRequestedBranch(ctx: AuthContext, requested?: string | null): string | null {
  if (isChainWide(ctx)) return requested ?? null;
  if (!ctx.branchId) throw new AppError(403, 'FORBIDDEN', 'Tài khoản chưa được gán chi nhánh');
  if (requested && requested !== ctx.branchId) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền truy cập chi nhánh này');
  return ctx.branchId;
}
function resolveCreateBranch(ctx: AuthContext, branchId?: string | null): string {
  if (branchId) {
    if (!isChainWide(ctx) && branchId !== ctx.branchId) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền tạo hồ sơ ngoài chi nhánh');
    return branchId;
  }
  if (ctx.branchId) return ctx.branchId;
  throw new AppError(400, 'VALIDATION_ERROR', 'Cần chọn chi nhánh cho hồ sơ học viên', [{ field: 'branchId', message: 'Vui lòng chọn một chi nhánh' }]);
}
function assertStudentScope(ctx: AuthContext, row: { userId: string; branchId: string | null }): void {
  if (isChainWide(ctx)) return;
  if (ctx.id === row.userId) return;
  if (isStudentStaff(ctx) && ctx.branchId && ctx.branchId === row.branchId) return;
  throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền truy cập hồ sơ học viên này');
}
export function studentView(row: StudentListRow) {
  const { _count, ...profile } = row;
  return { ...profile, enrollmentCount: _count.enrollments };
}
function enrollmentView(row: EnrollmentDetail) {
  return {
    ...row,
    enrolledAt: row.enrolledAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    tuitionBase: row.tuitionBase.toString(),
    discountAmount: row.discountAmount.toString(),
    finalTuition: row.finalTuition.toString(),
    class: { ...row.class, startDate: row.class.startDate.toISOString(), endDate: row.class.endDate.toISOString() },
    invoices: row.invoices.map((invoice) => ({ ...invoice, subtotal: invoice.subtotal.toString(), discountAmount: invoice.discountAmount.toString(), totalAmount: invoice.totalAmount.toString(), paidAmount: invoice.paidAmount.toString(), dueDate: invoice.dueDate.toISOString() })),
    requests: row.requests.map((request) => ({ ...request, feeAdjustment: request.feeAdjustment.toString(), createdAt: request.createdAt.toISOString(), reviewedAt: iso(request.reviewedAt), approvedAt: iso(request.approvedAt) })),
  };
}
function studentDetailView(row: StudentDetailRow) {
  const { _count, enrollments, ...profile } = row;
  const debt = enrollments.reduce((sum, enrollment) => sum.plus(enrollment.invoices
    .filter((invoice) => invoice.status !== 'CANCELLED' && invoice.status !== 'REFUNDED')
    .reduce((invSum, invoice) => invSum.plus(invoice.totalAmount.minus(invoice.paidAmount)), new Prisma.Decimal(0))), new Prisma.Decimal(0));
  return { ...profile, enrollmentCount: _count.enrollments, debt: debt.toFixed(0), enrollments: enrollments.map(enrollmentView) };
}
export async function auditInTx(tx: Tx, actorId: string, action: string, entity: string, entityId: string, before: unknown, after: unknown, meta: AuditMeta) {
  await tx.auditLog.create({ data: { actorId, action, entity, entityId, beforeJson: before === undefined ? undefined : before as Prisma.InputJsonValue, afterJson: after === undefined ? undefined : after as Prisma.InputJsonValue, ipAddress: meta.ipAddress ?? null, userAgent: meta.userAgent ?? null } });
}
function nextStudentCode(): string { return `HV${randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()}`; }
function parseDateOfBirth(value: string | null | undefined): Date | null {
  return value ? new Date(`${value}T00:00:00+07:00`) : null;
}

async function ensureUniqueStudentContact(tx: Tx, input: { phone?: string | null; email?: string | null }, exceptUserId?: string): Promise<void> {
  if (input.phone) {
    const found = await tx.user.findUnique({ where: { phone: input.phone }, select: { id: true, studentProfile: { select: { id: true } } } });
    if (found?.studentProfile && found.id !== exceptUserId) throw new AppError(409, 'STUDENT_ALREADY_EXISTS', 'Số điện thoại đã liên kết với hồ sơ học viên khác');
  }
  if (input.email) {
    const found = await tx.user.findUnique({ where: { email: input.email }, select: { id: true, studentProfile: { select: { id: true } } } });
    if (found?.studentProfile && found.id !== exceptUserId) throw new AppError(409, 'STUDENT_ALREADY_EXISTS', 'Email đã liên kết với hồ sơ học viên khác');
  }
}

/**
 * Tìm hoặc tạo hồ sơ học viên từ Lead trong cùng transaction ghi danh.
 * Ưu tiên tài khoản/số điện thoại/email đã có để không tạo trùng StudentProfile.
 */
export async function ensureStudentForLeadInTx(
  tx: Tx,
  lead: { id: string; fullName: string; phone: string; email: string | null; branchId: string | null },
  branchId: string,
  meta: AuditMeta,
  actorId: string,
): Promise<{ profile: StudentListRow; created: boolean }> {
  const byPhone = await tx.user.findUnique({ where: { phone: lead.phone }, select: { id: true, fullName: true, email: true, phone: true, branchId: true, studentProfile: { select: { id: true } } } });
  const byEmail = lead.email ? await tx.user.findUnique({ where: { email: lead.email.toLowerCase() }, select: { id: true, fullName: true, email: true, phone: true, branchId: true, studentProfile: { select: { id: true } } } }) : null;
  if (byPhone?.studentProfile && byEmail?.studentProfile && byPhone.id !== byEmail.id) {
    throw new AppError(409, 'STUDENT_CONTACT_CONFLICT', 'Số điện thoại và email đang thuộc hai hồ sơ học viên khác nhau');
  }
  const existingUser = byPhone?.studentProfile ? byPhone : byEmail?.studentProfile ? byEmail : byPhone ?? byEmail;
  if (existingUser?.studentProfile) {
    const profile = await tx.studentProfile.findUnique({ where: { id: existingUser.studentProfile.id }, select: studentListSelect });
    if (!profile) throw new AppError(409, 'STUDENT_NOT_FOUND', 'Không tải được hồ sơ học viên hiện có');
    return { profile, created: false };
  }

  let userId: string;
  if (existingUser) {
    const updatedUser = await tx.user.update({
      where: { id: existingUser.id },
      data: { ...(existingUser.email.endsWith('@meridian.local') && lead.email ? { email: lead.email.toLowerCase() } : {}), ...(existingUser.phone ? {} : { phone: lead.phone }) },
      select: { id: true },
    });
    userId = updatedUser.id;
  } else {
    const user = await tx.user.create({
      data: {
        email: lead.email?.toLowerCase() ?? `hv.${randomUUID().replace(/-/g, '').slice(0, 12)}@meridian.local`,
        phone: lead.phone,
        fullName: lead.fullName,
        passwordHash: await bcrypt.hash(randomUUID(), 10),
        branchId,
      },
      select: { id: true },
    });
    userId = user.id;
  }
  const profile = await tx.studentProfile.create({
    data: { userId, studentCode: nextStudentCode(), status: 'ACTIVE' },
    select: studentListSelect,
  });
  await auditInTx(tx, actorId, 'STUDENT_CREATED', 'StudentProfile', profile.id, undefined,
    { studentCode: profile.studentCode, userId: profile.user.id, branchId, sourceLeadId: lead.id, status: profile.status }, meta);
  return { profile, created: true };
}

export async function listStudents(ctx: AuthContext, query: StudentListQuery) {
  const staff = isStudentStaff(ctx);
  if (!staff) {
    const own = await prisma.studentProfile.findUnique({ where: { userId: ctx.id }, select: studentListSelect });
    return { students: own ? [studentView(own)] : [], total: own ? 1 : 0 };
  }
  const branchId = assertRequestedBranch(ctx, query.branchId);
  const where: Prisma.StudentProfileWhereInput = {
    ...(query.status ? { status: query.status } : {}),
    ...(branchId ? { user: { branchId } } : {}),
    ...(query.q ? { OR: [
      { studentCode: { contains: query.q, mode: 'insensitive' } },
      { user: { fullName: { contains: query.q, mode: 'insensitive' } } },
      { user: { phone: { contains: query.q } } },
      { user: { email: { contains: query.q, mode: 'insensitive' } } },
      { parentName: { contains: query.q, mode: 'insensitive' } },
      { parentPhone: { contains: query.q } },
    ] } : {}),
  };
  const orderBy: Prisma.StudentProfileOrderByWithRelationInput[] = query.sortBy === 'fullName'
    ? [{ user: { fullName: query.sortOrder } }, { id: 'asc' }]
    : [{ [query.sortBy]: query.sortOrder }, { id: 'asc' }];
  const [rows, total] = await prisma.$transaction([
    prisma.studentProfile.findMany({ where, orderBy, skip: (query.page - 1) * query.limit, take: query.limit, select: studentListSelect }),
    prisma.studentProfile.count({ where }),
  ]);
  return { students: rows.map(studentView), total };
}

export async function getStudent(ctx: AuthContext, studentId: string) {
  assertUuid(studentId, 'Không tìm thấy hồ sơ học viên');
  const row = await prisma.studentProfile.findUnique({ where: { id: studentId }, select: studentDetailSelect });
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy hồ sơ học viên');
  assertStudentScope(ctx, { userId: row.user.id, branchId: row.user.branchId });
  return studentDetailView(row);
}

export async function createStudent(ctx: AuthContext, input: CreateStudentInput, req: Request) {
  const branchId = resolveCreateBranch(ctx, input.branchId);
  const meta = metaFromRequest(req);
  const email = input.email?.trim().toLowerCase() ?? `hv.${randomUUID().replace(/-/g, '').slice(0, 12)}@meridian.local`;
  const phone = input.phone?.trim() || null;
  try {
    const row = await prisma.$transaction(async (tx) => {
      await ensureUniqueStudentContact(tx, { email, phone });
      const branch = await tx.branch.findUnique({ where: { id: branchId }, select: { id: true, isActive: true } });
      if (!branch) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy chi nhánh');
      if (!branch.isActive) throw new AppError(409, 'BRANCH_INACTIVE', 'Chi nhánh đã ngừng hoạt động');
      const user = await tx.user.create({ data: { email, phone, fullName: input.fullName, passwordHash: await bcrypt.hash(randomUUID(), 10), branchId }, select: { id: true } });
      const profile = await tx.studentProfile.create({ data: {
        userId: user.id, studentCode: nextStudentCode(), dateOfBirth: parseDateOfBirth(input.dateOfBirth),
        gender: input.gender ?? null, address: input.address ?? null, currentLevel: input.currentLevel ?? null,
        parentName: input.parentName ?? null, parentPhone: input.parentPhone ?? null, parentEmail: input.parentEmail ?? null,
        emergencyContact: input.emergencyContact ?? null, status: input.status ?? 'ACTIVE',
      }, select: studentListSelect });
      await auditInTx(tx, ctx.id, 'STUDENT_CREATED', 'StudentProfile', profile.id, undefined, { studentCode: profile.studentCode, userId: profile.user.id, branchId, status: profile.status, parentName: profile.parentName, parentPhone: profile.parentPhone }, meta);
      return profile;
    });
    return studentView(row);
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (isP2002(error)) throw new AppError(409, 'STUDENT_ALREADY_EXISTS', 'Email, số điện thoại hoặc mã học viên đã được sử dụng');
    throw error;
  }
}

export async function updateStudent(ctx: AuthContext, studentId: string, input: UpdateStudentInput, req: Request) {
  assertUuid(studentId, 'Không tìm thấy hồ sơ học viên');
  const meta = metaFromRequest(req);
  try {
    return await prisma.$transaction(async (tx) => {
      const current = await tx.studentProfile.findUnique({ where: { id: studentId }, select: studentDetailSelect });
      if (!current) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy hồ sơ học viên');
      assertStudentScope(ctx, { userId: current.user.id, branchId: current.user.branchId });
      const phone = input.phone === undefined ? current.user.phone : input.phone;
      const email = input.email === undefined ? current.user.email : input.email.trim().toLowerCase();
      await ensureUniqueStudentContact(tx, { phone, email }, current.user.id);
      const updatedUser = await tx.user.update({ where: { id: current.user.id }, data: {
        ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
        ...(input.email !== undefined ? { email: input.email.trim().toLowerCase() } : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
      }, select: { id: true, fullName: true, email: true, phone: true, branchId: true, status: true, branch: { select: { id: true, code: true, name: true } } } });
      const updated = await tx.studentProfile.update({ where: { id: studentId }, data: {
        ...(input.dateOfBirth !== undefined ? { dateOfBirth: parseDateOfBirth(input.dateOfBirth) } : {}),
        ...(input.gender !== undefined ? { gender: input.gender } : {}), ...(input.address !== undefined ? { address: input.address } : {}),
        ...(input.currentLevel !== undefined ? { currentLevel: input.currentLevel } : {}), ...(input.parentName !== undefined ? { parentName: input.parentName } : {}),
        ...(input.parentPhone !== undefined ? { parentPhone: input.parentPhone } : {}), ...(input.parentEmail !== undefined ? { parentEmail: input.parentEmail } : {}),
        ...(input.emergencyContact !== undefined ? { emergencyContact: input.emergencyContact } : {}), ...(input.status !== undefined ? { status: input.status } : {}),
      }, select: studentDetailSelect });
      await auditInTx(tx, ctx.id, 'STUDENT_UPDATED', 'StudentProfile', studentId,
        { fullName: current.user.fullName, email: current.user.email, phone: current.user.phone, status: current.status, parentName: current.parentName, parentPhone: current.parentPhone, parentEmail: current.parentEmail, currentLevel: current.currentLevel },
        { fullName: updatedUser.fullName, email: updatedUser.email, phone: updatedUser.phone, status: updated.status, parentName: updated.parentName, parentPhone: updated.parentPhone, parentEmail: updated.parentEmail, currentLevel: updated.currentLevel }, meta);
      return studentDetailView(updated);
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (isP2002(error)) throw new AppError(409, 'STUDENT_ALREADY_EXISTS', 'Email hoặc số điện thoại đã được sử dụng');
    throw error;
  }
}
