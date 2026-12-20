import { Router } from 'express';
import { authenticate } from '../../middlewares/auth';
import { asyncHandler } from '../../middlewares/errorHandler';
import { requirePermission } from '../../middlewares/rbac';
import { validateBody } from '../../middlewares/validate';
import { validateQuery } from '../../middlewares/validateQuery';
import { createClassController, timetableController } from './classes.controller';
import { createClassSchema, timetableQuerySchema } from './classes.schema';

export const classesRouter = Router();
classesRouter.use(authenticate);

/**
 * @openapi
 * /api/classes:
 *   post:
 *     summary: Mở lớp mới, sinh ClassSession theo totalSessions của khóa
 *     description: >
 *       Kiểm tra trong một transaction Serializable: sức chứa phòng (maxStudents <= Room.capacity),
 *       phòng và giảng viên chính/trợ giảng không trùng lịch cố định (ClassSchedule) hoặc buổi thực tế
 *       (ClassSession), và phòng không nằm trong RoomMaintenance PLANNED/ONGOING. Phòng phải cùng chi nhánh
 *       với lớp và đang ACTIVE. Xung đột hoặc lỗi serialization trả 409.
 *     tags: [Lớp học & Lịch]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [code, name, branchId, courseId, mainTeacherId, maxStudents, minStudents, startDate, schedules]
 *             properties:
 *               code: { type: string, example: 'CLS-COM-B1-01' }
 *               name: { type: string, example: 'Giao tiếp B1 – Lớp 01' }
 *               branchId: { type: string, format: uuid }
 *               courseId: { type: string, format: uuid }
 *               mainTeacherId: { type: string, format: uuid }
 *               assistantTeacherId: { type: string, format: uuid, nullable: true }
 *               maxStudents: { type: integer, minimum: 1, example: 20 }
 *               minStudents: { type: integer, minimum: 1, example: 6 }
 *               startDate: { type: string, format: date, example: '2026-01-05' }
 *               status: { type: string, enum: [PLANNED, OPEN], default: OPEN }
 *               schedules:
 *                 type: array
 *                 items:
 *                   type: object
 *                   required: [roomId, teacherId, dayOfWeek, startTime, endTime]
 *                   properties:
 *                     roomId: { type: string, format: uuid }
 *                     teacherId: { type: string, format: uuid }
 *                     dayOfWeek: { type: integer, minimum: 1, maximum: 7, description: '1 = Thứ 2 … 7 = Chủ nhật' }
 *                     startTime: { type: string, example: '18:00' }
 *                     endTime: { type: string, example: '19:30' }
 *     responses:
 *       201: { description: Đã mở lớp và sinh buổi học }
 *       400: { description: VALIDATION_ERROR }
 *       403: { description: FORBIDDEN (ngoài chi nhánh hoặc phòng khác chi nhánh) }
 *       404: { description: NOT_FOUND }
 *       409: { description: CLASS_CAPACITY_EXCEEDED, ROOM_UNAVAILABLE, SCHEDULE_ROOM_CONFLICT, SCHEDULE_TEACHER_CONFLICT, ROOM_MAINTENANCE_CONFLICT, SCHEDULE_CONFLICT, CLASS_CODE_EXISTS }
 */
classesRouter.post('/', requirePermission('class.manage'), validateBody(createClassSchema), asyncHandler(createClassController));

/**
 * @openapi
 * /api/classes/timetable:
 *   get:
 *     summary: Thời khóa biểu buổi học và lịch bảo trì phòng trong khoảng ngày
 *     description: Người không có system.manage bị khóa vào chi nhánh của tài khoản.
 *     tags: [Lớp học & Lịch]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: from
 *         required: true
 *         schema: { type: string, format: date }
 *       - in: query
 *         name: to
 *         required: true
 *         schema: { type: string, format: date }
 *       - in: query
 *         name: branchId
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Danh sách buổi học và bảo trì }
 *       400: { description: VALIDATION_ERROR }
 *       403: { description: FORBIDDEN }
 */
classesRouter.get('/timetable', requirePermission('class.view'), validateQuery(timetableQuerySchema), asyncHandler(timetableController));
