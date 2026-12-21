import { randomBytes } from 'node:crypto';
import type { Request } from 'express';
import type { AttendanceStatus, Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { getRedis } from '../../config/redis';
import type { AuthContext } from '../../middlewares/auth';
import { AppError } from '../../utils/apiResponse';
import { metaFromRequest } from '../audit/audit.service';
import { auditInTx } from '../students/students.service';
import type { ManualAttendanceInput, SessionLogInput } from './attendance.schema';

const QR_TTL_SECONDS = 90;
type Tx = Prisma.TransactionClient;
function assertStaffClass(ctx: AuthContext, row: { branchId: string; mainTeacherUserId: string; assistantTeacherUserId: string | null }) {
  if (ctx.permissions.has('system.manage')) return;
  const teacherCanManage = ctx.permissions.has('attendance.manage') && (ctx.id === row.mainTeacherUserId || ctx.id === row.assistantTeacherUserId);
  const branchCanManage = ctx.permissions.has('attendance.manage') && Boolean(ctx.branchId && ctx.branchId === row.branchId) && (ctx.permissions.has('class.manage') || ctx.permissions.has('branch.manage'));
  if (!teacherCanManage && !branchCanManage) throw new AppError(403, 'FORBIDDEN', 'Chỉ giảng viên phụ trách hoặc quản trị viên đúng phạm vi mới thao tác được lớp này');
}
async function sessionForStaff(ctx: AuthContext, sessionId: string) {
  const row = await prisma.classSession.findUnique({ where: { id: sessionId }, select: { id: true, classId: true, teacherId: true, sessionDate: true, sessionNumber: true, topic: true, homeworkNote: true, teacherRemark: true, status: true, class: { select: { branchId: true, mainTeacher: { select: { userId: true } }, assistantTeacher: { select: { userId: true } } } } } });
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy buổi học');
  assertStaffClass(ctx, { branchId: row.class.branchId, mainTeacherUserId: row.class.mainTeacher.userId, assistantTeacherUserId: row.class.assistantTeacher?.userId ?? null });
  return row;
}
async function audit(ctx: AuthContext, req: Request, action: string, entityId: string, after: unknown) {
  await prisma.$transaction(tx => auditInTx(tx, ctx.id, action, 'Attendance', entityId, undefined, after, metaFromRequest(req)));
}
export async function listTeacherSessions(ctx: AuthContext, from?: string, to?: string) {
  const branchLimited = !ctx.permissions.has('system.manage') && Boolean(ctx.branchId);
  const rows = await prisma.classSession.findMany({ where: { ...(from || to ? { sessionDate: { ...(from ? { gte: new Date(`${from}T00:00:00+07:00`) } : {}), ...(to ? { lte: new Date(`${to}T23:59:59+07:00`) } : {}) } } : {}), class: { ...(branchLimited && ctx.branchId ? { branchId: ctx.branchId } : {}), OR: [{ mainTeacher: { userId: ctx.id } }, { assistantTeacher: { userId: ctx.id } }] } }, orderBy: [{ sessionDate: 'asc' }, { sessionNumber: 'asc' }], take: 100, select: { id: true, sessionNumber: true, sessionDate: true, startTime: true, endTime: true, topic: true, homeworkNote: true, teacherRemark: true, status: true, class: { select: { id: true, code: true, name: true, branchId: true, branch: { select: { name: true } }, _count: { select: { enrollments: { where: { status: 'ACTIVE' } } } } } }, _count: { select: { attendances: true } } } });
  if (ctx.permissions.has('attendance.manage') || ctx.permissions.has('system.manage')) return rows;
  throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem danh sách điểm danh giảng viên');
}
export async function openQr(ctx: AuthContext, sessionId: string, req: Request) {
  const session = await sessionForStaff(ctx, sessionId);
  if (!ctx.permissions.has('attendance.manage')) throw new AppError(403, 'FORBIDDEN', 'Thiếu quyền mở phiên điểm danh');
  if (session.status === 'CANCELLED') throw new AppError(409, 'SESSION_CANCELLED', 'Buổi học đã bị hủy');
  const redis = getRedis();
  const token = randomBytes(32).toString('base64url');
  const key = `attendance:qr:${sessionId}`;
  await redis.set(key, token, 'EX', QR_TTL_SECONDS);
  const expiresAt = new Date(Date.now() + QR_TTL_SECONDS * 1000);
  await audit(ctx, req, 'ATTENDANCE_QR_OPENED', sessionId, { sessionId, expiresAt: expiresAt.toISOString(), ttlSeconds: QR_TTL_SECONDS });
  return { sessionId, token, ttlSeconds: QR_TTL_SECONDS, expiresAt: expiresAt.toISOString() };
}
export async function listSessionAttendance(ctx: AuthContext, sessionId: string) {
  const session = await sessionForStaff(ctx, sessionId);
  if (!ctx.permissions.has('attendance.manage') && !ctx.permissions.has('attendance.view')) throw new AppError(403, 'FORBIDDEN', 'Thiếu quyền xem điểm danh');
  return prisma.enrollment.findMany({ where: { classId: session.classId, status: 'ACTIVE' }, orderBy: { student: { user: { fullName: 'asc' } } }, select: { id: true, status: true, student: { select: { studentCode: true, user: { select: { fullName: true } } } }, attendances: { where: { sessionId }, select: { id: true, status: true, method: true, checkedInAt: true, note: true } } } });
}
export async function markManual(ctx: AuthContext, sessionId: string, enrollmentId: string, input: ManualAttendanceInput, req: Request) {
  const session = await sessionForStaff(ctx, sessionId);
  if (!ctx.permissions.has('attendance.manage')) throw new AppError(403, 'FORBIDDEN', 'Thiếu quyền điểm danh thủ công');
  const enrollment = await prisma.enrollment.findFirst({ where: { id: enrollmentId, classId: session.classId, status: 'ACTIVE' }, select: { id: true } });
  if (!enrollment) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy ghi danh đang hoạt động trong lớp');
  const row = await prisma.$transaction(async tx => {
    const existing = await tx.attendance.findUnique({ where: { sessionId_enrollmentId: { sessionId, enrollmentId } } });
    const saved = await tx.attendance.upsert({ where: { sessionId_enrollmentId: { sessionId, enrollmentId } }, create: { sessionId, enrollmentId, status: input.status, method: 'MANUAL', recordedById: ctx.id, note: input.note ?? null }, update: { status: input.status, method: 'MANUAL', recordedById: ctx.id, note: input.note ?? null, checkedInAt: new Date() } });
    await auditInTx(tx, ctx.id, existing ? 'ATTENDANCE_UPDATED' : 'ATTENDANCE_RECORDED', 'Attendance', saved.id, existing ? { status: existing.status, method: existing.method } : undefined, { sessionId, enrollmentId, status: saved.status, method: saved.method }, metaFromRequest(req));
    return saved;
  });
  return row;
}
export async function checkInWithQr(ctx: AuthContext, sessionId: string, token: string, req: Request) {
  const redis = getRedis();
  const stored = await redis.get(`attendance:qr:${sessionId}`);
  if (!stored) throw new AppError(410, 'QR_EXPIRED', 'Mã QR đã hết hạn hoặc đã được xoay. Vui lòng quét mã mới.');
  if (stored !== token) throw new AppError(401, 'QR_INVALID', 'Mã QR không hợp lệ hoặc đã bị thay thế.');
  const student = await prisma.studentProfile.findUnique({ where: { userId: ctx.id }, select: { id: true } });
  if (!student) throw new AppError(403, 'FORBIDDEN', 'Tài khoản hiện tại không phải tài khoản học viên');
  const session = await prisma.classSession.findUnique({ where: { id: sessionId }, select: { id: true, classId: true, status: true } });
  if (!session) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy buổi học');
  if (session.status === 'CANCELLED') throw new AppError(409, 'SESSION_CANCELLED', 'Buổi học đã bị hủy');
  const enrollment = await prisma.enrollment.findUnique({ where: { studentId_classId: { studentId: student.id, classId: session.classId } }, select: { id: true, status: true } });
  if (!enrollment || enrollment.status !== 'ACTIVE') throw new AppError(403, 'FORBIDDEN', 'Bạn không có ghi danh đang hoạt động trong lớp này');
  const recordedById = ctx.id;
  try {
    const saved = await prisma.$transaction(async tx => {
      const row = await tx.attendance.create({ data: { sessionId, enrollmentId: enrollment.id, status: 'PRESENT', method: 'QR', recordedById } });
      await auditInTx(tx, ctx.id, 'ATTENDANCE_QR_CHECKIN', 'Attendance', row.id, undefined, { sessionId, enrollmentId: enrollment.id, status: 'PRESENT', method: 'QR' }, metaFromRequest(req));
      return row;
    });
    return { attendance: saved, duplicate: false };
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
      const prior = await prisma.attendance.findUnique({ where: { sessionId_enrollmentId: { sessionId, enrollmentId: enrollment.id } }, select: { id: true, status: true, method: true, checkedInAt: true } });
      return { attendance: prior, duplicate: true };
    }
    throw error;
  }
}
export async function updateSessionLog(ctx: AuthContext, sessionId: string, input: SessionLogInput, req: Request) {
  const session = await sessionForStaff(ctx, sessionId);
  if (!ctx.permissions.has('attendance.manage')) throw new AppError(403, 'FORBIDDEN', 'Thiếu quyền cập nhật nhật ký buổi học');
  const before = { topic: session.topic, homeworkNote: session.homeworkNote, teacherRemark: session.teacherRemark };
  const after = await prisma.classSession.update({ where: { id: sessionId }, data: { topic: input.topic ?? null, homeworkNote: input.homeworkNote ?? null, teacherRemark: input.teacherRemark ?? null }, select: { id: true, topic: true, homeworkNote: true, teacherRemark: true } });
  await prisma.$transaction(tx => auditInTx(tx, ctx.id, 'TEACHING_LOG_UPDATED', 'ClassSession', sessionId, before, after, metaFromRequest(req)));
  return after;
}
export const attendanceStatus: AttendanceStatus[] = ['PRESENT', 'LATE', 'ABSENT', 'EXCUSED'];
