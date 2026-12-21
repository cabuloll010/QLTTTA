import { randomUUID } from 'node:crypto';
import type { Request } from 'express';
import { prisma } from '../../config/prisma';
import type { AuthContext } from '../../middlewares/auth';
import { AppError } from '../../utils/apiResponse';
import { metaFromRequest } from '../audit/audit.service';
import { auditInTx } from '../students/students.service';
import type { CommunicationInput, GradeInput, GradeListQuery } from './grades.schema';

const skills = ['LISTENING', 'SPEAKING', 'READING', 'WRITING'] as const;

function assertGradeInput(input: GradeInput) {
  const scores = [input.listening, input.speaking, input.reading, input.writing, input.midterm, input.final, input.participation];
  if (scores.some((score) => !Number.isFinite(score) || score < 0 || score > 10)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Điểm từng thành phần phải nằm trong khoảng 0 đến 10');
  }
  const weights = [input.weights.listening, input.weights.speaking, input.weights.reading, input.weights.writing];
  if (weights.some((weight) => !Number.isFinite(weight) || weight <= 0 || weight > 100)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Trọng số từng kỹ năng phải lớn hơn 0 và không vượt quá 100%');
  }
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  if (Math.abs(totalWeight - 100) > 0.001) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Tổng trọng số bốn kỹ năng phải bằng 100%');
  }
  if (input.period.includes(':')) throw new AppError(400, 'VALIDATION_ERROR', 'Tên kỳ đánh giá không được chứa dấu hai chấm');
}

function assertGradePermission(ctx: AuthContext) {
  if (!ctx.permissions.has('lms.grade')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền nhập bảng điểm');
}
function assertViewer(ctx: AuthContext) {
  if (!ctx.permissions.has('lms.view')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem bảng điểm');
}
function assertTeacher(ctx: AuthContext, row: { teacherUserId: string; assistantUserId: string | null }) {
  if (ctx.permissions.has('system.manage')) return;
  if (ctx.permissions.has('lms.grade') && (ctx.id === row.teacherUserId || ctx.id === row.assistantUserId)) return;
  throw new AppError(403, 'FORBIDDEN', 'Chỉ giảng viên phụ trách lớp mới được thao tác bảng điểm');
}
async function enrollmentRecord(enrollmentId: string) {
  const row = await prisma.enrollment.findUnique({ where: { id: enrollmentId }, select: {
    id: true, studentId: true, classId: true,
    student: { select: { userId: true, parentName: true, parentPhone: true, parentEmail: true, user: { select: { fullName: true } } } },
    class: { select: { id: true, code: true, name: true, mainTeacher: { select: { userId: true } }, assistantTeacher: { select: { userId: true } } } },
    grades: { orderBy: [{ recordedAt: 'asc' }, { id: 'asc' }], select: { id: true, assessment: true, skill: true, score: true, weight: true, remark: true, recordedAt: true } },
    communications: { orderBy: { createdAt: 'desc' }, select: { id: true, period: true, summary: true, status: true, sentAt: true, readAt: true, createdAt: true } },
  } });
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy ghi danh');
  return row;
}
async function assertStudentOwnsEnrollment(ctx: AuthContext, studentUserId: string) {
  if (ctx.permissions.has('system.manage')) return;
  if (ctx.id !== studentUserId || !ctx.permissions.has('lms.view')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem dữ liệu học vụ của học viên này');
}
function safeGrades(rows: Awaited<ReturnType<typeof enrollmentRecord>>['grades']) {
  const periods = new Map<string, { assessment: string; scores: Record<string, number>; weights: Record<string, number>; remark: string | null; recordedAt: string; midterm: number | null; final: number | null; participation: number | null }>();
  for (const grade of rows) {
    const separator = grade.assessment.lastIndexOf(':');
    const period = separator > 0 ? grade.assessment.slice(0, separator) : grade.assessment;
    const legacyComponent = separator < 0 && grade.skill === null && ['MIDTERM', 'FINAL', 'PARTICIPATION'].includes(grade.assessment);
    if (legacyComponent) continue;
    const groupKey = separator < 0 && grade.skill === null ? 'Không phân kỳ' : period;
    const item = periods.get(groupKey) ?? { assessment: groupKey, scores: {}, weights: {}, remark: grade.remark, recordedAt: grade.recordedAt.toISOString(), midterm: null, final: null, participation: null };
    if (separator < 0 && grade.skill === null && grade.assessment === 'MIDTERM') item.midterm = Number(grade.score);
    if (separator < 0 && grade.skill === null && grade.assessment === 'FINAL') item.final = Number(grade.score);
    if (separator < 0 && grade.skill === null && grade.assessment === 'PARTICIPATION') item.participation = Number(grade.score);
    if (grade.skill) {
      item.scores[grade.skill] = Number(grade.score);
      item.weights[grade.skill] = Number(grade.weight);
    } else if (separator > 0) {
      const component = grade.assessment.slice(separator + 1);
      if (component === 'MIDTERM') item.midterm = Number(grade.score);
      if (component === 'FINAL') item.final = Number(grade.score);
      if (component === 'PARTICIPATION') item.participation = Number(grade.score);
    }
    if (grade.remark) item.remark = grade.remark;
    periods.set(groupKey, item);
  }
  const standalone = [...periods.values()];
  return standalone.map((item) => {
    const weighted = skills.reduce((sum, skill) => sum + (item.scores[skill] ?? 0) * (item.weights[skill] ?? 0) / 100, 0);
    return { ...item, scores: { LISTENING: item.scores.LISTENING ?? null, SPEAKING: item.scores.SPEAKING ?? null, READING: item.scores.READING ?? null, WRITING: item.scores.WRITING ?? null }, total: Math.round(weighted * 100) / 100 };
  });
}

export async function listGrades(ctx: AuthContext, query: GradeListQuery) {
  assertViewer(ctx);
  if (query.enrollmentId) {
    const row = await enrollmentRecord(query.enrollmentId);
    if (ctx.permissions.has('lms.grade')) assertTeacher(ctx, { teacherUserId: row.class.mainTeacher.userId, assistantUserId: row.class.assistantTeacher?.userId ?? null });
    else await assertStudentOwnsEnrollment(ctx, row.student.userId);
    return [{ enrollmentId: row.id, studentName: ctx.permissions.has('lms.grade') ? row.student.user.fullName : undefined, class: row.class, grades: safeGrades(row.grades), communications: ctx.permissions.has('lms.grade') ? row.communications : row.communications.filter((item) => item.status === 'SENT' || item.status === 'READ') }];
  }
  if (ctx.permissions.has('system.manage')) throw new AppError(400, 'VALIDATION_ERROR', 'Cần chỉ định ghi danh để xem bảng điểm');
  if (ctx.permissions.has('lms.grade')) throw new AppError(400, 'VALIDATION_ERROR', 'Giảng viên cần chọn ghi danh cụ thể để xem bảng điểm');
  const profile = await prisma.studentProfile.findUnique({ where: { userId: ctx.id }, select: { id: true } });
  if (!profile) throw new AppError(403, 'FORBIDDEN', 'Tài khoản không có hồ sơ học viên');
  const enrollments = await prisma.enrollment.findMany({ where: { studentId: profile.id, ...(query.classId ? { classId: query.classId } : {}) }, select: { id: true } });
  return Promise.all(enrollments.map(async ({ id }) => {
    const row = await enrollmentRecord(id);
    return { enrollmentId: row.id, class: row.class, grades: safeGrades(row.grades), communications: row.communications.filter((item) => item.status === 'SENT' || item.status === 'READ') };
  }));
}

export async function listStudentEnrollments(ctx: AuthContext) {
  assertViewer(ctx);
  const profile = await prisma.studentProfile.findUnique({ where: { userId: ctx.id }, select: { id: true } });
  if (!profile) throw new AppError(403, 'FORBIDDEN', 'Tài khoản không có hồ sơ học viên');
  return prisma.enrollment.findMany({ where: { studentId: profile.id }, orderBy: { enrolledAt: 'desc' }, select: { id: true, status: true, class: { select: { id: true, code: true, name: true } } } });
}

export async function listClassEnrollments(ctx: AuthContext, classId: string) {
  assertGradePermission(ctx);
  const cls = await prisma.class.findUnique({ where: { id: classId }, select: { id: true, branchId: true, mainTeacher: { select: { userId: true } }, assistantTeacher: { select: { userId: true } } } });
  if (!cls) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy lớp học');
  assertTeacher(ctx, { teacherUserId: cls.mainTeacher.userId, assistantUserId: cls.assistantTeacher?.userId ?? null });
  return prisma.enrollment.findMany({ where: { classId, status: 'ACTIVE' }, orderBy: { student: { user: { fullName: 'asc' } } }, select: { id: true, class: { select: { id: true, code: true, name: true } }, student: { select: { studentCode: true, user: { select: { fullName: true } } } } } });
}

export async function listGradeableClasses(ctx: AuthContext) {
  assertGradePermission(ctx);
  const classFilter = ctx.permissions.has('system.manage') ? {} : { OR: [{ mainTeacher: { userId: ctx.id } }, { assistantTeacher: { userId: ctx.id } }] };
  return prisma.class.findMany({ where: classFilter, orderBy: { code: 'asc' }, select: { id: true, code: true, name: true, enrollments: { where: { status: 'ACTIVE' }, select: { id: true } } } });
}

export async function saveGrade(ctx: AuthContext, enrollmentId: string, input: GradeInput, req: Request) {
  assertGradePermission(ctx);
  assertGradeInput(input);
  const row = await enrollmentRecord(enrollmentId);
  assertTeacher(ctx, { teacherUserId: row.class.mainTeacher.userId, assistantUserId: row.class.assistantTeacher?.userId ?? null });
  if (row.student.userId === ctx.id) throw new AppError(403, 'FORBIDDEN', 'Giảng viên không tự nhập điểm cho chính mình');
  const data = [
    { skill: 'LISTENING' as const, score: input.listening, weight: input.weights.listening },
    { skill: 'SPEAKING' as const, score: input.speaking, weight: input.weights.speaking },
    { skill: 'READING' as const, score: input.reading, weight: input.weights.reading },
    { skill: 'WRITING' as const, score: input.writing, weight: input.weights.writing },
  ];
  const aggregate = Math.round(data.reduce((sum, item) => sum + item.score * item.weight / 100, 0) * 100) / 100;
  const before = row.grades.filter((grade) => grade.assessment === input.period || grade.assessment.startsWith(`${input.period}:`) || grade.assessment === 'MIDTERM' || grade.assessment === 'FINAL' || grade.assessment === 'PARTICIPATION').map((grade) => ({ assessment: grade.assessment, skill: grade.skill, score: Number(grade.score), weight: Number(grade.weight), remark: grade.remark }));
  await prisma.$transaction(async (tx) => {
    for (const item of data) {
      const existing = await tx.grade.findFirst({ where: { enrollmentId, assessment: { in: [`${input.period}:${item.skill}`, input.period] }, skill: item.skill }, orderBy: { recordedAt: 'desc' }, select: { id: true } });
      if (existing) await tx.grade.update({ where: { id: existing.id }, data: { assessment: `${input.period}:${item.skill}`, score: item.score, weight: item.weight, remark: input.remark ?? null } });
      else await tx.grade.create({ data: { enrollmentId, assessment: `${input.period}:${item.skill}`, skill: item.skill, score: item.score, weight: item.weight, remark: input.remark ?? null } });
    }
    for (const [assessment, score] of [['MIDTERM', input.midterm], ['FINAL', input.final], ['PARTICIPATION', input.participation]] as const) {
      const key = `${input.period}:${assessment}`;
      const existing = await tx.grade.findFirst({ where: { enrollmentId, assessment: { in: [key, assessment] }, skill: null }, orderBy: { recordedAt: 'desc' }, select: { id: true } });
      if (existing) await tx.grade.update({ where: { id: existing.id }, data: { assessment: key, score, remark: input.remark ?? null } });
      else await tx.grade.create({ data: { enrollmentId, assessment: key, score, weight: 0, remark: input.remark ?? null } });
    }
    await auditInTx(tx, ctx.id, before.length ? 'GRADE_UPDATED' : 'GRADE_CREATED', 'Grade', enrollmentId, { period: input.period, grades: before }, { period: input.period, skills: data, midterm: input.midterm, final: input.final, participation: input.participation, weightedTotal: aggregate }, metaFromRequest(req));
  });
  return { enrollmentId, period: input.period, skills: data, weightedTotal: aggregate, midterm: input.midterm, final: input.final, participation: input.participation, remark: input.remark ?? null };
}

export async function createCommunication(ctx: AuthContext, enrollmentId: string, input: CommunicationInput, req: Request) {
  assertGradePermission(ctx);
  const row = await enrollmentRecord(enrollmentId);
  assertTeacher(ctx, { teacherUserId: row.class.mainTeacher.userId, assistantUserId: row.class.assistantTeacher?.userId ?? null });
  const id = randomUUID();
  return prisma.$transaction(async (tx) => {
    const saved = await tx.communication.create({ data: { id, enrollmentId, period: input.period, summary: input.summary, status: 'SENT', sentAt: new Date() } });
    await auditInTx(tx, ctx.id, 'GRADE_COMMUNICATION_SENT', 'Communication', id, undefined, { enrollmentId, period: saved.period, summary: saved.summary, status: saved.status, sentAt: saved.sentAt?.toISOString() }, metaFromRequest(req));
    return saved;
  });
}

export async function markCommunicationRead(ctx: AuthContext, communicationId: string) {
  const row = await prisma.communication.findUnique({ where: { id: communicationId }, select: { id: true, enrollment: { select: { student: { select: { userId: true } } } } } });
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy sổ liên lạc');
  await assertStudentOwnsEnrollment(ctx, row.enrollment.student.userId);
  if (!ctx.permissions.has('system.manage') && ctx.id !== row.enrollment.student.userId) throw new AppError(403, 'FORBIDDEN', 'Chỉ học viên nhận sổ liên lạc mới được đánh dấu đã xem');
  return prisma.$transaction(async (tx) => {
    const saved = await tx.communication.update({ where: { id: communicationId }, data: { status: 'READ', readAt: new Date() }, select: { id: true, enrollmentId: true, period: true, status: true, sentAt: true, readAt: true } });
    await auditInTx(tx, ctx.id, 'GRADE_COMMUNICATION_READ', 'Communication', saved.id, undefined, { enrollmentId: saved.enrollmentId, period: saved.period, status: saved.status, readAt: saved.readAt?.toISOString() }, {});
    return saved;
  });
}
