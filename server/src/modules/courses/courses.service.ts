import type { Prisma } from '@prisma/client';
import type { Request } from 'express';
import { prisma } from '../../config/prisma';
import type { AuthContext } from '../../middlewares/auth';
import { AppError } from '../../utils/apiResponse';
import { metaFromRequest, writeAudit } from '../audit/audit.service';
import type {
  CourseListQuery,
  CreateCourseInput,
  CreateLessonPlanInput,
  ReorderLessonPlansInput,
  UpdateCourseInput,
  UpdateLessonPlanInput,
} from './courses.schema';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Trạng thái lớp đang "sống": còn ảnh hưởng lịch/sĩ số nên khóa sửa cấu trúc khóa học. */
const ACTIVE_CLASS_STATUSES = ['PLANNED', 'OPEN', 'ONGOING'] as const;

const lessonPlanSelect = { id: true, courseId: true, orderNo: true, title: true, objectives: true, content: true } as const;

const courseSelect = {
  id: true,
  code: true,
  name: true,
  track: true,
  levelFrom: true,
  levelTo: true,
  totalSessions: true,
  durationMinutes: true,
  tuitionFee: true,
  minPassScore: true,
  minAttendance: true,
  description: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  lessonPlans: { orderBy: { orderNo: 'asc' }, select: lessonPlanSelect },
  _count: { select: { classes: true } },
} as const;

type CourseRow = Prisma.CourseGetPayload<{ select: typeof courseSelect }>;

function assertUuid(value: string, message: string): void {
  if (!UUID_RE.test(value)) throw new AppError(404, 'NOT_FOUND', message);
}

function toCourseView(row: CourseRow) {
  const { _count, lessonPlans, ...course } = row;
  return {
    ...course,
    tuitionFee: course.tuitionFee.toString(),
    minPassScore: course.minPassScore.toString(),
    minAttendance: course.minAttendance.toString(),
    lessonPlanCount: lessonPlans.length,
    classCount: _count.classes,
  };
}

function toCourseDetail(row: CourseRow) {
  return { ...toCourseView(row), lessonPlans: row.lessonPlans };
}

async function loadCourseOrThrow(id: string) {
  assertUuid(id, 'Không tìm thấy khóa học');
  const row = await prisma.course.findUnique({ where: { id }, select: courseSelect });
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy khóa học');
  return row;
}

async function assertNoOpenClassesForStructuralChange(tx: Prisma.TransactionClient, courseId: string, changes: { totalSessions?: number; levelFrom?: string; levelTo?: string; track?: string }, current: { totalSessions: number; levelFrom: string; levelTo: string; track: string }) {
  const touchesStructure =
    (changes.totalSessions !== undefined && changes.totalSessions !== current.totalSessions) ||
    (changes.levelFrom !== undefined && changes.levelFrom !== current.levelFrom) ||
    (changes.levelTo !== undefined && changes.levelTo !== current.levelTo) ||
    (changes.track !== undefined && changes.track !== current.track);
  if (!touchesStructure) return;
  const openClass = await tx.class.findFirst({ where: { courseId, status: { in: [...ACTIVE_CLASS_STATUSES] } }, select: { id: true, code: true } });
  if (openClass) {
    throw new AppError(409, 'COURSE_HAS_OPEN_CLASSES', `Không thể đổi cấu trúc khóa học đang có lớp mở (${openClass.code}). Hãy hoàn tất hoặc hủy lớp trước.`);
  }
}

export async function listCourses(query: CourseListQuery) {
  const where: Prisma.CourseWhereInput = {
    ...(query.track ? { track: query.track } : {}),
    ...(query.status === 'active' ? { isActive: true } : query.status === 'inactive' ? { isActive: false } : {}),
    ...(query.q
      ? {
          OR: [
            { name: { contains: query.q, mode: 'insensitive' } },
            { code: { contains: query.q, mode: 'insensitive' } },
            { levelFrom: { contains: query.q, mode: 'insensitive' } },
            { levelTo: { contains: query.q, mode: 'insensitive' } },
          ],
        }
      : {}),
  };
  const rows = await prisma.course.findMany({ where, orderBy: [{ track: 'asc' }, { code: 'asc' }], select: courseSelect });
  return rows.map(toCourseView);
}

export async function getCourse(courseId: string) {
  return toCourseDetail(await loadCourseOrThrow(courseId));
}

export async function createCourse(ctx: AuthContext, input: CreateCourseInput, req: Request) {
  const meta = metaFromRequest(req);
  try {
    const row = await prisma.$transaction(async (tx) => {
      const created = await tx.course.create({
        data: {
          code: input.code,
          name: input.name,
          track: input.track,
          levelFrom: input.levelFrom,
          levelTo: input.levelTo,
          totalSessions: input.totalSessions,
          durationMinutes: input.durationMinutes,
          tuitionFee: input.tuitionFee,
          minPassScore: input.minPassScore,
          minAttendance: input.minAttendance,
          description: input.description ?? null,
        },
        select: courseSelect,
      });
      await tx.auditLog.create({
        data: {
          actorId: ctx.id,
          action: 'COURSE_CREATED',
          entity: 'Course',
          entityId: created.id,
          afterJson: { code: created.code, name: created.name, track: created.track, totalSessions: created.totalSessions, tuitionFee: created.tuitionFee.toString(), isActive: created.isActive },
          ipAddress: meta.ipAddress ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });
      return created;
    });
    return toCourseView(row);
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
      throw new AppError(409, 'COURSE_CODE_EXISTS', 'Mã khóa học đã tồn tại');
    }
    throw error;
  }
}

export async function updateCourse(ctx: AuthContext, courseId: string, input: UpdateCourseInput, req: Request) {
  assertUuid(courseId, 'Không tìm thấy khóa học');
  const meta = metaFromRequest(req);
  const row = await prisma.$transaction(async (tx) => {
    const current = await tx.course.findUnique({ where: { id: courseId }, select: courseSelect });
    if (!current) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy khóa học');

    await assertNoOpenClassesForStructuralChange(tx, courseId, input, current);

    if (input.totalSessions !== undefined && input.totalSessions < current.lessonPlans.length) {
      throw new AppError(409, 'TOTAL_SESSIONS_BELOW_LESSON_PLANS', `Không thể giảm tổng số buổi xuống dưới số buổi đã có trong đề cương (${current.lessonPlans.length} buổi)`);
    }
    if (input.totalSessions !== undefined && input.totalSessions < current.totalSessions) {
      const maxSessionsBought = await tx.enrollment.aggregate({
        where: { class: { courseId } },
        _max: { sessionsBought: true },
      });
      if (maxSessionsBought._max.sessionsBought !== null && input.totalSessions < maxSessionsBought._max.sessionsBought) {
        throw new AppError(409, 'TOTAL_SESSIONS_BELOW_ENROLLMENT', `Không thể giảm tổng số buổi dưới gói buổi đã bán (${maxSessionsBought._max.sessionsBought} buổi)`);
      }
    }

    const updated = await tx.course.update({
      where: { id: courseId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.track !== undefined ? { track: input.track } : {}),
        ...(input.levelFrom !== undefined ? { levelFrom: input.levelFrom } : {}),
        ...(input.levelTo !== undefined ? { levelTo: input.levelTo } : {}),
        ...(input.totalSessions !== undefined ? { totalSessions: input.totalSessions } : {}),
        ...(input.durationMinutes !== undefined ? { durationMinutes: input.durationMinutes } : {}),
        ...(input.tuitionFee !== undefined ? { tuitionFee: input.tuitionFee } : {}),
        ...(input.minPassScore !== undefined ? { minPassScore: input.minPassScore } : {}),
        ...(input.minAttendance !== undefined ? { minAttendance: input.minAttendance } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
      select: courseSelect,
    });

    await tx.auditLog.create({
      data: {
        actorId: ctx.id,
        action: 'COURSE_UPDATED',
        entity: 'Course',
        entityId: courseId,
        beforeJson: { name: current.name, track: current.track, levelFrom: current.levelFrom, levelTo: current.levelTo, totalSessions: current.totalSessions, tuitionFee: current.tuitionFee.toString(), isActive: current.isActive },
        afterJson: { name: updated.name, track: updated.track, levelFrom: updated.levelFrom, levelTo: updated.levelTo, totalSessions: updated.totalSessions, tuitionFee: updated.tuitionFee.toString(), isActive: updated.isActive },
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
      },
    });
    return updated;
  });
  return toCourseView(row);
}

/** Chỉ xóa được khi khóa chưa có lớp/ghi danh; nếu đã có thì hướng dẫn tắt kích hoạt. */
export async function deleteCourse(ctx: AuthContext, courseId: string, req: Request) {
  assertUuid(courseId, 'Không tìm thấy khóa học');
  const meta = metaFromRequest(req);
  await prisma.$transaction(async (tx) => {
    const current = await tx.course.findUnique({ where: { id: courseId }, select: { id: true, code: true, name: true, track: true, totalSessions: true, isActive: true, _count: { select: { classes: true } } } });
    if (!current) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy khóa học');
    const enrollmentCount = await tx.enrollment.count({ where: { class: { courseId } } });
    if (current._count.classes > 0 || enrollmentCount > 0) {
      throw new AppError(409, 'COURSE_IN_USE', 'Khóa học đã có lớp hoặc ghi danh, không thể xóa. Hãy tắt kích hoạt thay vì xóa.');
    }
    await tx.course.delete({ where: { id: courseId } });
    await tx.auditLog.create({
      data: {
        actorId: ctx.id,
        action: 'COURSE_DELETED',
        entity: 'Course',
        entityId: courseId,
        beforeJson: { code: current.code, name: current.name, track: current.track, totalSessions: current.totalSessions, isActive: current.isActive },
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
      },
    });
  });
}

/* ------------------------------ LessonPlan ------------------------------ */

async function loadCourseWithPlans(tx: Prisma.TransactionClient | typeof prisma, courseId: string) {
  const course = await tx.course.findUnique({ where: { id: courseId }, select: { id: true, code: true, totalSessions: true, lessonPlans: { orderBy: { orderNo: 'asc' }, select: lessonPlanSelect } } });
  if (!course) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy khóa học');
  return course;
}

/** Gán lại orderNo 1..n an toàn với unique([courseId, orderNo]) nhờ bước trung gian số âm. */
async function reassignOrderInTransaction(tx: Prisma.TransactionClient, orderedIds: string[]): Promise<void> {
  for (let i = 0; i < orderedIds.length; i += 1) {
    await tx.lessonPlan.update({ where: { id: orderedIds[i] }, data: { orderNo: -(i + 1) } });
  }
  for (let i = 0; i < orderedIds.length; i += 1) {
    await tx.lessonPlan.update({ where: { id: orderedIds[i] }, data: { orderNo: i + 1 } });
  }
}

export async function createLessonPlan(ctx: AuthContext, courseId: string, input: CreateLessonPlanInput, req: Request) {
  assertUuid(courseId, 'Không tìm thấy khóa học');
  const meta = metaFromRequest(req);
  const created = await prisma.$transaction(async (tx) => {
    const course = await loadCourseWithPlans(tx, courseId);
    if (course.lessonPlans.length >= course.totalSessions) {
      throw new AppError(409, 'LESSON_PLAN_LIMIT_REACHED', `Đề cương đã đủ ${course.totalSessions} buổi theo quy định của khóa học`);
    }
    const existingOrders = new Set(course.lessonPlans.map((plan) => plan.orderNo));
    const orderNo = input.orderNo ?? Math.max(0, ...course.lessonPlans.map((plan) => plan.orderNo)) + 1;
    if (orderNo > course.totalSessions) {
      throw new AppError(400, 'VALIDATION_ERROR', `Thứ tự buổi không được vượt quá tổng số buổi của khóa (${course.totalSessions})`, [{ field: 'orderNo', message: `Tối đa ${course.totalSessions}` }]);
    }
    if (existingOrders.has(orderNo)) {
      throw new AppError(409, 'LESSON_PLAN_ORDER_EXISTS', `Buổi số ${orderNo} đã có trong đề cương`);
    }
    const plan = await tx.lessonPlan.create({
      data: { courseId, orderNo, title: input.title, objectives: input.objectives ?? null, content: input.content ?? null },
      select: lessonPlanSelect,
    });
    await tx.auditLog.create({
      data: {
        actorId: ctx.id,
        action: 'LESSON_PLAN_CREATED',
        entity: 'LessonPlan',
        entityId: plan.id,
        afterJson: { courseId, orderNo, title: plan.title },
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
      },
    });
    return plan;
  });
  return created;
}

export async function updateLessonPlan(ctx: AuthContext, courseId: string, planId: string, input: UpdateLessonPlanInput, req: Request) {
  assertUuid(courseId, 'Không tìm thấy khóa học');
  assertUuid(planId, 'Không tìm thấy buổi học trong đề cương');
  const meta = metaFromRequest(req);
  return prisma.$transaction(async (tx) => {
    const current = await tx.lessonPlan.findFirst({ where: { id: planId, courseId }, select: lessonPlanSelect });
    if (!current) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy buổi học trong đề cương');
    const updated = await tx.lessonPlan.update({
      where: { id: planId },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.objectives !== undefined ? { objectives: input.objectives } : {}),
        ...(input.content !== undefined ? { content: input.content } : {}),
      },
      select: lessonPlanSelect,
    });
    await tx.auditLog.create({
      data: {
        actorId: ctx.id,
        action: 'LESSON_PLAN_UPDATED',
        entity: 'LessonPlan',
        entityId: planId,
        beforeJson: { title: current.title, objectives: current.objectives, content: current.content },
        afterJson: { title: updated.title, objectives: updated.objectives, content: updated.content },
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
      },
    });
    return updated;
  });
}

export async function deleteLessonPlan(ctx: AuthContext, courseId: string, planId: string, req: Request) {
  assertUuid(courseId, 'Không tìm thấy khóa học');
  assertUuid(planId, 'Không tìm thấy buổi học trong đề cương');
  const meta = metaFromRequest(req);
  await prisma.$transaction(async (tx) => {
    const course = await loadCourseWithPlans(tx, courseId);
    const current = course.lessonPlans.find((plan) => plan.id === planId);
    if (!current) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy buổi học trong đề cương');
    await tx.lessonPlan.delete({ where: { id: planId } });
    const remainingIds = course.lessonPlans.filter((plan) => plan.id !== planId).map((plan) => plan.id);
    if (remainingIds.length > 0) await reassignOrderInTransaction(tx, remainingIds);
    await tx.auditLog.create({
      data: {
        actorId: ctx.id,
        action: 'LESSON_PLAN_DELETED',
        entity: 'LessonPlan',
        entityId: planId,
        beforeJson: { courseId, orderNo: current.orderNo, title: current.title },
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
      },
    });
  });
}

export async function reorderLessonPlans(ctx: AuthContext, courseId: string, input: ReorderLessonPlansInput, req: Request) {
  assertUuid(courseId, 'Không tìm thấy khóa học');
  const meta = metaFromRequest(req);
  const { orderedIds } = input;
  if (new Set(orderedIds).size !== orderedIds.length) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Danh sách thứ tự có mã buổi bị trùng', [{ field: 'orderedIds', message: 'Có phần tử trùng nhau' }]);
  }
  await prisma.$transaction(async (tx) => {
    const course = await loadCourseWithPlans(tx, courseId);
    const existingIds = new Set(course.lessonPlans.map((plan) => plan.id));
    const sameSet = orderedIds.length === existingIds.size && orderedIds.every((id) => existingIds.has(id));
    if (!sameSet) {
      throw new AppError(400, 'LESSON_PLAN_ORDER_MISMATCH', 'Danh sách thứ tự phải chứa đúng và đủ toàn bộ buổi học hiện có của khóa');
    }
    const before = course.lessonPlans.map((plan) => ({ id: plan.id, orderNo: plan.orderNo }));
    await reassignOrderInTransaction(tx, orderedIds);
    await tx.auditLog.create({
      data: {
        actorId: ctx.id,
        action: 'LESSON_PLANS_REORDERED',
        entity: 'Course',
        entityId: courseId,
        beforeJson: { order: before },
        afterJson: { order: orderedIds.map((id, index) => ({ id, orderNo: index + 1 })) },
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
      },
    });
  });
  return getCourse(courseId);
}
