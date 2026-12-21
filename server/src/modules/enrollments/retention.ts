import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { authenticate } from '../../middlewares/auth';
import { asyncHandler } from '../../middlewares/errorHandler';
import { requirePermission } from '../../middlewares/rbac';
import { validateQuery } from '../../middlewares/validateQuery';
import { AppError, sendSuccess } from '../../utils/apiResponse';
import { metaFromRequest } from '../audit/audit.service';
import { auditInTx } from '../students/students.service';
import { isStudentStaff, isChainWide } from '../students/students.service';

const querySchema = z.object({ q: z.preprocess((v) => v === '' ? undefined : v, z.string().trim().max(100).optional()), branchId: z.preprocess((v) => v === '' ? undefined : v, z.uuid().optional()), page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(20) });
type Q = z.infer<typeof querySchema>;
const router = Router();
router.use(authenticate);

router.get('/retention', requirePermission('crm.view'), validateQuery(querySchema), asyncHandler(async (req, res) => {
  const ctx = req.auth!;
  const q = req.validatedQuery as Q;
  if (isStudentStaff(ctx) && !isChainWide(ctx) && !ctx.branchId) throw new AppError(403, 'FORBIDDEN', 'Tài khoản chưa được gán chi nhánh');
  if (q.branchId && !isChainWide(ctx) && q.branchId !== ctx.branchId) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem chi nhánh khác');
  const branchId = isChainWide(ctx) ? q.branchId : ctx.branchId;
  const now = new Date();
  const cutoff = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  const active = await prisma.enrollment.findMany({
    where: { status: 'ACTIVE', class: { status: { in: ['OPEN', 'ONGOING'] }, ...(branchId ? { branchId } : {}) }, student: { ...(isStudentStaff(ctx) ? {} : { userId: ctx.id }) } },
    select: { id: true, studentId: true, classId: true, sessionsBought: true, sessionsUsed: true, retentionNotified: true, enrolledAt: true, student: { select: { studentCode: true, user: { select: { fullName: true, phone: true, email: true } } } }, class: { select: { id: true, code: true, name: true, endDate: true, branchId: true, branch: { select: { name: true } }, course: { select: { name: true } } } } },
    orderBy: [{ class: { endDate: 'asc' } }, { id: 'asc' }],
  });
  const candidate = active.filter((e) => e.sessionsBought - e.sessionsUsed <= 4 || (e.class.endDate >= now && e.class.endDate <= cutoff));
  const studentIds = [...new Set(candidate.map((e) => e.studentId))];
  const followups = studentIds.length ? await prisma.enrollment.findMany({ where: { studentId: { in: studentIds }, status: { in: ['ACTIVE', 'RESERVED', 'TRANSFERRED', 'COMPLETED'] } }, select: { studentId: true, classId: true, enrolledAt: true } }) : [];
  const continuedEnrollmentExists = (enrollment: typeof candidate[number]) => followups.some((next) => next.studentId === enrollment.studentId && next.classId !== enrollment.classId);
  const eligible = candidate.filter((enrollment) => !continuedEnrollmentExists(enrollment));
  const leads = await prisma.lead.findMany({ where: { phone: { in: [...new Set(eligible.map((e) => e.student.user.phone).filter((x): x is string => Boolean(x)))] }, ...(branchId ? { branchId } : {}) }, select: { id: true, phone: true, branchId: true } });
  const rows = eligible.filter((e) => !q.q || `${e.student.user.fullName} ${e.student.user.phone ?? ''} ${e.student.studentCode} ${e.class.name}`.toLocaleLowerCase('vi-VN').includes(q.q.toLocaleLowerCase('vi-VN'))).map((e) => ({ id: e.id, studentId: e.studentId, studentCode: e.student.studentCode, studentName: e.student.user.fullName, phone: e.student.user.phone, email: e.student.user.email, classId: e.class.id, classCode: e.class.code, className: e.class.name, courseName: e.class.course.name, branchName: e.class.branch.name, endDate: e.class.endDate.toISOString(), remainingSessions: Math.max(0, e.sessionsBought - e.sessionsUsed), retentionNotified: e.retentionNotified, leadId: leads.find((l) => l.phone === e.student.user.phone && (!l.branchId || l.branchId === e.class.branchId))?.id ?? null }));
  const uniqueStudents = new Set(candidate.map((e) => e.studentId));
  const retainedStudents = new Set(candidate.filter(continuedEnrollmentExists).map((e) => e.studentId));
  const total = rows.length;
  sendSuccess(res, { rows: rows.slice((q.page - 1) * q.limit, q.page * q.limit), stats: { eligibleStudents: uniqueStudents.size, retainedStudents: retainedStudents.size, retentionRate: uniqueStudents.size ? Math.round(retainedStudents.size * 1000 / uniqueStudents.size) / 10 : 0 } }, { page: q.page, limit: q.limit, total, totalPages: Math.max(1, Math.ceil(total / q.limit)) });
}));

router.post('/retention/:id/call', requirePermission('crm.update'), asyncHandler(async (req, res) => {
  const ctx = req.auth!; const meta = metaFromRequest(req); const id = String(req.params.id);
  const result = await prisma.$transaction(async (tx) => {
    const enrollment = await tx.enrollment.findUnique({ where: { id }, select: { id: true, retentionNotified: true, student: { select: { user: { select: { phone: true } } } }, class: { select: { branchId: true, name: true } } } });
    if (!enrollment) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy ghi danh');
    if (!isChainWide(ctx) && (!ctx.branchId || ctx.branchId !== enrollment.class.branchId)) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền thao tác chi nhánh này');
    const phone = enrollment.student.user.phone;
    if (!phone) throw new AppError(409, 'LEAD_NOT_FOUND', 'Học viên chưa có số điện thoại để khớp Lead');
    const lead = await tx.lead.findFirst({ where: { phone, ...(isChainWide(ctx) ? {} : { branchId: ctx.branchId }) }, select: { id: true, branchId: true } });
    if (!lead) throw new AppError(409, 'LEAD_NOT_FOUND', 'Chưa có Lead khớp số điện thoại; hãy tạo Lead trước khi tạo tác vụ gọi');
    if (enrollment.retentionNotified) throw new AppError(409, 'CONFLICT', 'Ghi danh này đã có tác vụ gọi nhắc; hãy bật lại trạng thái cần nhắc trước');
    const changed = await tx.enrollment.updateMany({ where: { id, retentionNotified: false }, data: { retentionNotified: true } });
    if (changed.count !== 1) throw new AppError(409, 'CONFLICT', 'Tác vụ gọi nhắc đã được tạo bởi yêu cầu khác');
    const activity = await tx.leadActivity.create({ data: { leadId: lead.id, authorId: ctx.id, type: 'CALL', content: `Gọi chăm sóc tái đăng ký khóa ${enrollment.class.name}.` }, select: { id: true } });
    await auditInTx(tx, ctx.id, 'RETENTION_CALL_CREATED', 'Enrollment', id, { retentionNotified: false }, { retentionNotified: true, leadId: lead.id, activityId: activity.id }, meta);
    return activity;
  });
  sendSuccess(res, { activity: result }, undefined, 201);
}));

router.post('/retention/:id/reset', requirePermission('crm.update'), asyncHandler(async (req, res) => {
  const ctx = req.auth!; const meta = metaFromRequest(req); const id = String(req.params.id);
  await prisma.$transaction(async (tx) => {
    const row = await tx.enrollment.findUnique({ where: { id }, select: { id: true, retentionNotified: true, class: { select: { branchId: true } } } });
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy ghi danh');
    if (!isChainWide(ctx) && (!ctx.branchId || ctx.branchId !== row.class.branchId)) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền thao tác chi nhánh này');
    if (!row.retentionNotified) throw new AppError(409, 'CONFLICT', 'Ghi danh đang ở trạng thái cần nhắc');
    await tx.enrollment.update({ where: { id }, data: { retentionNotified: false } });
    await auditInTx(tx, ctx.id, 'RETENTION_REMINDER_RESET', 'Enrollment', id, { retentionNotified: true }, { retentionNotified: false }, meta);
  });
  sendSuccess(res, { reset: true });
}));
export const retentionRouter = router;
