import { Router } from 'express';
import { authenticate } from '../../middlewares/auth';
import { asyncHandler } from '../../middlewares/errorHandler';
import { requirePermission } from '../../middlewares/rbac';
import { validateBody } from '../../middlewares/validate';
import { validateQuery } from '../../middlewares/validateQuery';
import {
  createCourseController,
  createLessonPlanController,
  deleteCourseController,
  deleteLessonPlanController,
  getCourseController,
  listCoursesController,
  reorderLessonPlansController,
  updateCourseController,
  updateLessonPlanController,
} from './courses.controller';
import {
  courseListQuerySchema,
  createCourseSchema,
  createLessonPlanSchema,
  reorderLessonPlansSchema,
  updateCourseSchema,
  updateLessonPlanSchema,
} from './courses.schema';

export const coursesRouter = Router();
coursesRouter.use(authenticate);

/**
 * @openapi
 * /api/courses:
 *   get:
 *     summary: Danh sách khóa học toàn chuỗi (lọc theo dòng, trạng thái, từ khóa)
 *     description: >
 *       Khóa học là danh mục dùng chung toàn hệ thống nên không giới hạn theo chi nhánh.
 *     tags: [Khóa học & Đề cương]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: q
 *         schema: { type: string }
 *         description: Tìm theo tên, mã hoặc trình độ
 *       - in: query
 *         name: track
 *         schema: { type: string, enum: [COMMUNICATION, TOEIC, IELTS, KIDS, BUSINESS] }
 *       - in: query
 *         name: status
 *         schema: { type: string, enum: [active, inactive] }
 *     responses:
 *       200: { description: Danh sách khóa học kèm số buổi đề cương và số lớp }
 *       400: { description: VALIDATION_ERROR }
 *       401: { description: UNAUTHORIZED }
 *       403: { description: FORBIDDEN }
 *   post:
 *     summary: Tạo khóa học mới
 *     tags: [Khóa học & Đề cương]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [code, name, track, levelFrom, levelTo, totalSessions, tuitionFee]
 *             properties:
 *               code: { type: string, example: 'COM-B1' }
 *               name: { type: string, example: 'Giao tiếp B1' }
 *               track: { type: string, enum: [COMMUNICATION, TOEIC, IELTS, KIDS, BUSINESS] }
 *               levelFrom: { type: string, example: 'A2' }
 *               levelTo: { type: string, example: 'B1' }
 *               totalSessions: { type: integer, minimum: 1, maximum: 200, example: 30 }
 *               durationMinutes: { type: integer, minimum: 30, maximum: 240, default: 90 }
 *               tuitionFee: { type: number, minimum: 0, example: 6500000 }
 *               minPassScore: { type: number, minimum: 0, maximum: 10, default: 5 }
 *               minAttendance: { type: number, minimum: 0, maximum: 100, default: 80 }
 *               description: { type: string }
 *     responses:
 *       201: { description: Đã tạo khóa học }
 *       400: { description: VALIDATION_ERROR }
 *       403: { description: FORBIDDEN }
 *       409: { description: COURSE_CODE_EXISTS }
 */
coursesRouter.get('/', requirePermission('course.view'), validateQuery(courseListQuerySchema), asyncHandler(listCoursesController));
coursesRouter.post('/', requirePermission('course.manage'), validateBody(createCourseSchema), asyncHandler(createCourseController));

/**
 * @openapi
 * /api/courses/{id}:
 *   get:
 *     summary: Chi tiết khóa học kèm đề cương buổi học
 *     tags: [Khóa học & Đề cương]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Chi tiết khóa học và LessonPlan }
 *       403: { description: FORBIDDEN }
 *       404: { description: NOT_FOUND }
 *   put:
 *     summary: Cập nhật khóa học
 *     description: >
 *       Không cho đổi mã khóa. Không thể đổi totalSessions/track/trình độ khi khóa đang có lớp
 *       ở trạng thái PLANNED/OPEN/ONGOING; không thể giảm totalSessions dưới số buổi đã có.
 *     tags: [Khóa học & Đề cương]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name: { type: string }
 *               track: { type: string, enum: [COMMUNICATION, TOEIC, IELTS, KIDS, BUSINESS] }
 *               levelFrom: { type: string }
 *               levelTo: { type: string }
 *               totalSessions: { type: integer }
 *               durationMinutes: { type: integer }
 *               tuitionFee: { type: number }
 *               minPassScore: { type: number }
 *               minAttendance: { type: number }
 *               description: { type: string, nullable: true }
 *               isActive: { type: boolean }
 *     responses:
 *       200: { description: Đã cập nhật khóa học }
 *       400: { description: VALIDATION_ERROR }
 *       403: { description: FORBIDDEN }
 *       404: { description: NOT_FOUND }
 *       409: { description: COURSE_HAS_OPEN_CLASSES hoặc TOTAL_SESSIONS_BELOW_LESSON_PLANS }
 *   delete:
 *     summary: Xóa khóa học chưa có lớp hoặc ghi danh
 *     description: Nếu khóa đã có lớp/ghi danh trả 409 COURSE_IN_USE; hãy tắt isActive thay vì xóa.
 *     tags: [Khóa học & Đề cương]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Đã xóa khóa học }
 *       403: { description: FORBIDDEN }
 *       404: { description: NOT_FOUND }
 *       409: { description: COURSE_IN_USE }
 */
coursesRouter.get('/:id', requirePermission('course.view'), asyncHandler(getCourseController));
coursesRouter.put('/:id', requirePermission('course.manage'), validateBody(updateCourseSchema), asyncHandler(updateCourseController));
coursesRouter.delete('/:id', requirePermission('course.manage'), asyncHandler(deleteCourseController));

/**
 * @openapi
 * /api/courses/{id}/lesson-plans:
 *   post:
 *     summary: Thêm một buổi vào đề cương khóa học
 *     description: Không cho vượt quá totalSessions; orderNo mặc định là buổi kế tiếp.
 *     tags: [Khóa học & Đề cương]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [title]
 *             properties:
 *               title: { type: string, example: 'Buổi 1: Giới thiệu và mục tiêu khóa học' }
 *               objectives: { type: string }
 *               content: { type: string }
 *               orderNo: { type: integer, minimum: 1 }
 *     responses:
 *       201: { description: Đã tạo buổi học }
 *       400: { description: VALIDATION_ERROR }
 *       403: { description: FORBIDDEN }
 *       404: { description: NOT_FOUND }
 *       409: { description: LESSON_PLAN_LIMIT_REACHED hoặc LESSON_PLAN_ORDER_EXISTS }
 */
coursesRouter.post('/:id/lesson-plans', requirePermission('course.manage'), validateBody(createLessonPlanSchema), asyncHandler(createLessonPlanController));

/**
 * @openapi
 * /api/courses/{id}/lesson-plans/reorder:
 *   put:
 *     summary: Sắp xếp lại toàn bộ đề cương trong một transaction
 *     description: orderedIds phải chứa đúng và đủ mọi buổi hiện có; máy chủ gán orderNo 1..n.
 *     tags: [Khóa học & Đề cương]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [orderedIds]
 *             properties:
 *               orderedIds: { type: array, items: { type: string, format: uuid } }
 *     responses:
 *       200: { description: Đề cương sau khi sắp xếp lại }
 *       400: { description: VALIDATION_ERROR hoặc LESSON_PLAN_ORDER_MISMATCH }
 *       403: { description: FORBIDDEN }
 *       404: { description: NOT_FOUND }
 */
coursesRouter.put('/:id/lesson-plans/reorder', requirePermission('course.manage'), validateBody(reorderLessonPlansSchema), asyncHandler(reorderLessonPlansController));

/**
 * @openapi
 * /api/courses/{id}/lesson-plans/{planId}:
 *   put:
 *     summary: Cập nhật nội dung một buổi học
 *     tags: [Khóa học & Đề cương]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *       - in: path
 *         name: planId
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               title: { type: string }
 *               objectives: { type: string, nullable: true }
 *               content: { type: string, nullable: true }
 *     responses:
 *       200: { description: Đã cập nhật buổi học }
 *       400: { description: VALIDATION_ERROR }
 *       403: { description: FORBIDDEN }
 *       404: { description: NOT_FOUND }
 *   delete:
 *     summary: Xóa một buổi học và đánh lại số thứ tự còn lại
 *     tags: [Khóa học & Đề cương]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *       - in: path
 *         name: planId
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Đã xóa buổi học }
 *       403: { description: FORBIDDEN }
 *       404: { description: NOT_FOUND }
 */
coursesRouter.put('/:id/lesson-plans/:planId', requirePermission('course.manage'), validateBody(updateLessonPlanSchema), asyncHandler(updateLessonPlanController));
coursesRouter.delete('/:id/lesson-plans/:planId', requirePermission('course.manage'), asyncHandler(deleteLessonPlanController));
