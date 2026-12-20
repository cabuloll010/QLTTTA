import type { Prisma } from '@prisma/client';
import type { Request } from 'express';
import { prisma } from '../../config/prisma';
import type { AuthContext } from '../../middlewares/auth';
import { AppError } from '../../utils/apiResponse';
import { metaFromRequest } from '../audit/audit.service';
import type { CreateClassInput, TimetableQuery } from './classes.schema';

/** Múi giờ vận hành của trung tâm (Việt Nam không có DST, cố định UTC+7). */
const TZ_OFFSET = '+07:00';
const ACTIVE_CLASS_STATUSES = ['PLANNED', 'OPEN', 'ONGOING'] as const;
const ACTIVE_MAINTENANCE_STATUSES = ['PLANNED', 'ONGOING'] as const;
const MAX_SCAN_DAYS = 1500;

type Slot = CreateClassInput['schedules'][number];
type Tx = Prisma.TransactionClient;

interface PlannedSession {
  sessionNumber: number;
  ymd: string;
  weekday: number;
  slot: Slot;
  startAt: Date;
  endAt: Date;
}

function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function overlaps(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && aEnd > bStart;
}

function localInstant(ymd: string, hhmm: string): Date {
  return new Date(`${ymd}T${hhmm}:00${TZ_OFFSET}`);
}

function weekdayOf(ymd: string): number {
  const day = new Date(`${ymd}T00:00:00Z`).getUTCDay();
  return day === 0 ? 7 : day;
}

function addDaysYmd(ymd: string, days: number): string {
  return new Date(new Date(`${ymd}T00:00:00Z`).getTime() + days * 86_400_000).toISOString().slice(0, 10);
}

function isP2034(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2034';
}

function isP2002(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
}

/** Sinh đúng `totalSessions` buổi, bắt đầu từ startDate, đi theo các khung thứ trong lịch tuần. */
function planSessions(startDate: string, schedules: Slot[], totalSessions: number): PlannedSession[] {
  const bySlot = new Map(schedules.map((slot) => [slot.dayOfWeek, slot]));
  const planned: PlannedSession[] = [];
  for (let offset = 0; offset < MAX_SCAN_DAYS && planned.length < totalSessions; offset += 1) {
    const ymd = addDaysYmd(startDate, offset);
    const weekday = weekdayOf(ymd);
    const slot = bySlot.get(weekday);
    if (!slot) continue;
    planned.push({
      sessionNumber: planned.length + 1,
      ymd,
      weekday,
      slot,
      startAt: localInstant(ymd, slot.startTime),
      endAt: localInstant(ymd, slot.endTime),
    });
  }
  if (planned.length < totalSessions) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Lịch học không sinh đủ số buổi của khóa trong khoảng thời gian cho phép');
  }
  return planned;
}

/**
 * Kiểm tra trùng lịch 3 chiều trong cùng transaction Serializable.
 * - Phòng: không trùng với lịch tuần (ClassSchedule) hoặc buổi thực tế (ClassSession) của lớp khác.
 * - Giảng viên/trợ giảng: không trùng với lịch tuần hoặc buổi thực tế của lớp khác.
 * - Bảo trì: không trùng với RoomMaintenance đang PLANNED/ONGOING của phòng.
 * Học viên (ghi danh) sẽ được kiểm tra ở lát 3.5 khi có Enrollment.
 */
async function assertNoConflicts(tx: Tx, roomId: string, teacherIds: string[], sessions: PlannedSession[]): Promise<void> {
  const first = sessions[0].ymd;
  const last = sessions[sessions.length - 1].ymd;
  const firstDate = new Date(`${first}T00:00:00.000Z`);
  const lastDate = new Date(`${last}T00:00:00.000Z`);
  const weekdays = [...new Set(sessions.map((s) => s.weekday))];

  const recurring = await tx.classSchedule.findMany({
    where: {
      dayOfWeek: { in: weekdays },
      class: { status: { in: [...ACTIVE_CLASS_STATUSES] }, startDate: { lte: lastDate }, endDate: { gte: firstDate } },
      OR: [{ roomId }, { teacherId: { in: teacherIds } }],
    },
    select: { roomId: true, teacherId: true, dayOfWeek: true, startTime: true, endTime: true },
  });
  for (const plan of sessions) {
    for (const row of recurring) {
      if (row.dayOfWeek !== plan.weekday) continue;
      if (!overlaps(minutesOf(plan.slot.startTime), minutesOf(plan.slot.endTime), minutesOf(row.startTime), minutesOf(row.endTime))) continue;
      if (row.roomId === roomId) throw new AppError(409, 'SCHEDULE_ROOM_CONFLICT', `Phòng học đã có lịch cố định vào ${plan.ymd} lúc ${row.startTime}–${row.endTime}`);
      if (teacherIds.includes(row.teacherId)) throw new AppError(409, 'SCHEDULE_TEACHER_CONFLICT', `Giảng viên đã có lịch cố định vào ${plan.ymd} lúc ${row.startTime}–${row.endTime}`);
    }
  }

  const sessionRows = await tx.classSession.findMany({
    where: {
      sessionDate: { gte: firstDate, lte: lastDate },
      status: { not: 'CANCELLED' },
      OR: [{ roomId }, { teacherId: { in: teacherIds } }],
    },
    select: { roomId: true, teacherId: true, sessionDate: true, startTime: true, endTime: true },
  });
  for (const plan of sessions) {
    const ymd = plan.ymd;
    for (const row of sessionRows) {
      if (row.sessionDate.toISOString().slice(0, 10) !== ymd) continue;
      if (!overlaps(minutesOf(plan.slot.startTime), minutesOf(plan.slot.endTime), minutesOf(row.startTime), minutesOf(row.endTime))) continue;
      if (row.roomId === roomId) throw new AppError(409, 'SCHEDULE_ROOM_CONFLICT', `Phòng học đã có buổi học vào ${ymd} lúc ${row.startTime}–${row.endTime}`);
      if (teacherIds.includes(row.teacherId)) throw new AppError(409, 'SCHEDULE_TEACHER_CONFLICT', `Giảng viên đã có buổi dạy vào ${ymd} lúc ${row.startTime}–${row.endTime}`);
    }
  }

  const maintenances = await tx.roomMaintenance.findMany({
    where: {
      roomId,
      status: { in: [...ACTIVE_MAINTENANCE_STATUSES] },
      startsAt: { lt: sessions[sessions.length - 1].endAt },
      endsAt: { gt: sessions[0].startAt },
    },
    select: { startsAt: true, endsAt: true },
  });
  for (const plan of sessions) {
    const hit = maintenances.find((m) => m.startsAt < plan.endAt && m.endsAt > plan.startAt);
    if (hit) throw new AppError(409, 'ROOM_MAINTENANCE_CONFLICT', `Phòng đang bảo trì trùng buổi ${plan.ymd} lúc ${plan.slot.startTime}–${plan.slot.endTime}`);
  }
}

export async function createClass(ctx: AuthContext, input: CreateClassInput, req: Request) {
  if (!ctx.permissions.has('system.manage') && ctx.branchId !== input.branchId) {
    throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền tạo lớp ở chi nhánh này');
  }
  if (input.minStudents > input.maxStudents) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Sĩ số tối thiểu không được vượt sĩ số tối đa', [{ field: 'minStudents', message: 'Phải nhỏ hơn hoặc bằng sĩ số tối đa' }]);
  }
  const roomIds = [...new Set(input.schedules.map((slot) => slot.roomId))];
  if (roomIds.length !== 1) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Một lớp chỉ được sử dụng một phòng học', [{ field: 'schedules', message: 'Mọi khung lịch phải cùng một phòng' }]);
  }
  const roomId = roomIds[0];
  const teacherIds = [...new Set([input.mainTeacherId, input.assistantTeacherId].filter((id): id is string => Boolean(id)))];
  if (input.schedules.some((slot) => !teacherIds.includes(slot.teacherId))) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Giảng viên của từng khung lịch phải là giảng viên chính hoặc trợ giảng của lớp');
  }
  if (input.assistantTeacherId && input.assistantTeacherId === input.mainTeacherId) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Trợ giảng không được trùng giảng viên chính');
  }
  const meta = metaFromRequest(req);

  try {
    return await prisma.$transaction(
      async (tx) => {
        const course = await tx.course.findUnique({ where: { id: input.courseId }, select: { id: true, code: true, totalSessions: true, isActive: true } });
        if (!course) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy khóa học');
        if (!course.isActive) throw new AppError(409, 'COURSE_INACTIVE', 'Khóa học đã tắt kích hoạt, không thể mở lớp mới');

        const branch = await tx.branch.findUnique({ where: { id: input.branchId }, select: { id: true, isActive: true } });
        if (!branch) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy chi nhánh');
        if (!branch.isActive) throw new AppError(409, 'BRANCH_INACTIVE', 'Chi nhánh đang ngừng hoạt động');

        const room = await tx.room.findUnique({ where: { id: roomId }, select: { id: true, branchId: true, code: true, capacity: true, status: true } });
        if (!room) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy phòng học');
        // Chống IDOR chéo chi nhánh: phòng phải thuộc đúng chi nhánh của lớp.
        if (room.branchId !== input.branchId) throw new AppError(403, 'FORBIDDEN', 'Phòng học không thuộc chi nhánh của lớp');
        if (room.status !== 'ACTIVE') throw new AppError(409, 'ROOM_UNAVAILABLE', 'Phòng học đang bảo trì hoặc ngừng hoạt động, không thể gán vào lớp');
        // Sức chứa đọc trực tiếp từ DB trong transaction, không tin giá trị client gửi lên.
        if (input.maxStudents > room.capacity) {
          throw new AppError(409, 'CLASS_CAPACITY_EXCEEDED', `Sĩ số tối đa (${input.maxStudents}) vượt sức chứa phòng ${room.code} (${room.capacity})`);
        }

        const teachers = await tx.teacherProfile.findMany({ where: { id: { in: teacherIds }, isActive: true }, select: { id: true } });
        if (teachers.length !== teacherIds.length) throw new AppError(400, 'VALIDATION_ERROR', 'Giảng viên chính hoặc trợ giảng không tồn tại hoặc đã ngừng hoạt động');

        const sessions = planSessions(input.startDate, input.schedules, course.totalSessions);
        await assertNoConflicts(tx, roomId, teacherIds, sessions);

        const classRow = await tx.class.create({
          data: {
            code: input.code,
            name: input.name,
            branchId: input.branchId,
            courseId: input.courseId,
            mainTeacherId: input.mainTeacherId,
            assistantTeacherId: input.assistantTeacherId ?? null,
            maxStudents: input.maxStudents,
            minStudents: input.minStudents,
            startDate: sessions[0].startAt,
            endDate: sessions[sessions.length - 1].endAt,
            status: input.status,
          },
          select: { id: true, code: true, name: true, branchId: true, courseId: true, maxStudents: true, minStudents: true, startDate: true, endDate: true, status: true },
        });

        for (const slot of input.schedules) {
          await tx.classSchedule.create({
            data: { classId: classRow.id, roomId, teacherId: slot.teacherId, dayOfWeek: slot.dayOfWeek, startTime: slot.startTime, endTime: slot.endTime },
          });
        }
        await tx.classSession.createMany({
          data: sessions.map((plan) => ({
            classId: classRow.id,
            roomId,
            teacherId: plan.slot.teacherId,
            sessionNumber: plan.sessionNumber,
            sessionDate: new Date(`${plan.ymd}T00:00:00.000Z`),
            startTime: plan.slot.startTime,
            endTime: plan.slot.endTime,
          })),
        });
        await tx.auditLog.create({
          data: {
            actorId: ctx.id,
            action: 'CLASS_CREATED',
            entity: 'Class',
            entityId: classRow.id,
            afterJson: { code: classRow.code, branchId: classRow.branchId, courseId: classRow.courseId, roomId, maxStudents: classRow.maxStudents, sessions: sessions.length },
            ipAddress: meta.ipAddress ?? null,
            userAgent: meta.userAgent ?? null,
          },
        });
        return { ...classRow, sessionCount: sessions.length };
      },
      { isolationLevel: 'Serializable' },
    );
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (isP2034(error)) throw new AppError(409, 'SCHEDULE_CONFLICT', 'Lịch vừa thay đổi đồng thời, vui lòng tải lại và thử lại');
    if (isP2002(error)) throw new AppError(409, 'CLASS_CODE_EXISTS', 'Mã lớp đã tồn tại');
    throw error;
  }
}

/** Thời khóa biểu theo khoảng ngày. Phạm vi chi nhánh được áp ở đây: không có system.manage thì bị khóa vào chi nhánh của mình. */
export async function getTimetable(ctx: AuthContext, query: TimetableQuery) {
  const isSystem = ctx.permissions.has('system.manage');
  if (!isSystem && query.branchId && query.branchId !== ctx.branchId) {
    throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem thời khóa biểu chi nhánh này');
  }
  const branchId = isSystem ? query.branchId ?? null : ctx.branchId;
  if (!branchId) return { sessions: [], maintenances: [] };

  const from = new Date(`${query.from}T00:00:00.000Z`);
  const to = new Date(`${query.to}T00:00:00.000Z`);
  const [sessions, maintenances] = await Promise.all([
    prisma.classSession.findMany({
      where: { sessionDate: { gte: from, lte: to }, status: { not: 'CANCELLED' }, class: { branchId } },
      orderBy: [{ sessionDate: 'asc' }, { startTime: 'asc' }],
      select: {
        id: true, sessionNumber: true, sessionDate: true, startTime: true, endTime: true, status: true,
        class: { select: { id: true, code: true, name: true } },
        room: { select: { id: true, code: true, name: true, floor: true } },
        teacher: { select: { id: true, user: { select: { fullName: true } } } },
      },
    }),
    prisma.roomMaintenance.findMany({
      where: { room: { branchId }, status: { in: [...ACTIVE_MAINTENANCE_STATUSES] }, startsAt: { lt: localInstant(addDaysYmd(query.to, 1), '00:00') }, endsAt: { gt: localInstant(query.from, '00:00') } },
      orderBy: { startsAt: 'asc' },
      select: { id: true, roomId: true, startsAt: true, endsAt: true, reason: true, status: true },
    }),
  ]);
  return { sessions, maintenances };
}
