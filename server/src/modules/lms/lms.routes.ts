import { Router } from 'express';
import { authenticate } from '../../middlewares/auth';
import { asyncHandler } from '../../middlewares/errorHandler';
import { requirePermission } from '../../middlewares/rbac';
import { validateBody } from '../../middlewares/validate';
import { validateQuery } from '../../middlewares/validateQuery';
import { examsRouter } from './exams.routes';
import { optionalSingleFile, uploadSingleFile } from '../../middlewares/upload';
import {
  assignmentsController,
  createAssignmentController,
  createMaterialController,
  deleteAssignmentController,
  deleteMaterialController,
  downloadAssignmentController,
  downloadMaterialController,
  downloadSubmissionController,
  getAssignmentController,
  gradeSubmissionController,
  materialsController,
  sessionsController,
  submitAssignmentController,
  updateAssignmentController,
} from './lms.controller';
import {
  createAssignmentSchema,
  createMaterialSchema,
  gradeSubmissionSchema,
  materialListQuerySchema,
  sessionListQuerySchema,
  submitAssignmentSchema,
  updateAssignmentSchema,
} from './lms.schema';

export const lmsRouter = Router();
lmsRouter.use(authenticate);
lmsRouter.use(examsRouter);

/**
 * @openapi
 * /api/lms/sessions:
 *   get:
 *     summary: Buổi học trong phạm vi kho học liệu của người dùng
 *     tags: [Học liệu & Bài tập]
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: query, name: search, schema: { type: string } }]
 *     responses: { 200: { description: Danh sách buổi học theo lớp phụ trách hoặc lớp đang học } }
 */
lmsRouter.get('/sessions', requirePermission('lms.view'), validateQuery(sessionListQuerySchema), asyncHandler(sessionsController));

/**
 * @openapi
 * /api/lms/materials:
 *   get:
 *     summary: Danh sách học liệu (lọc theo buổi học)
 *     tags: [Học liệu & Bài tập]
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: query, name: sessionId, schema: { type: string, format: uuid } }]
 *     responses: { 200: { description: Học liệu trong phạm vi được phép } }
 */
lmsRouter.get('/materials', requirePermission('lms.view'), validateQuery(materialListQuerySchema), asyncHandler(materialsController));

/**
 * @openapi
 * /api/lms/materials:
 *   post:
 *     summary: Tải học liệu lên buổi học (multipart, kiểm tra magic bytes, tối đa 10MB)
 *     tags: [Học liệu & Bài tập]
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required: [sessionId, title, file]
 *             properties:
 *               sessionId: { type: string, format: uuid }
 *               title: { type: string }
 *               file: { type: string, format: binary }
 *     responses:
 *       201: { description: Học liệu đã lưu }
 *       400: { description: VALIDATION_ERROR / INVALID_FILE_TYPE }
 *       413: { description: FILE_TOO_LARGE }
 */
lmsRouter.post('/materials', requirePermission('lms.manage_material'), uploadSingleFile, validateBody(createMaterialSchema), asyncHandler(createMaterialController));
lmsRouter.delete('/materials/:materialId', requirePermission('lms.manage_material'), asyncHandler(deleteMaterialController));
lmsRouter.get('/materials/:materialId/download', requirePermission('lms.view'), asyncHandler(downloadMaterialController));

/**
 * @openapi
 * /api/lms/assignments:
 *   get:
 *     summary: Danh sách bài tập trong phạm vi của người dùng
 *     tags: [Học liệu & Bài tập]
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Danh sách bài tập kèm bài nộp theo quyền } }
 */
lmsRouter.get('/assignments', requirePermission('lms.view'), asyncHandler(assignmentsController));
lmsRouter.post('/assignments', requirePermission('lms.manage_material'), optionalSingleFile, validateBody(createAssignmentSchema), asyncHandler(createAssignmentController));
lmsRouter.get('/assignments/:assignmentId', requirePermission('lms.submit'), asyncHandler(getAssignmentController));
lmsRouter.put('/assignments/:assignmentId', requirePermission('lms.manage_material'), validateBody(updateAssignmentSchema), asyncHandler(updateAssignmentController));
lmsRouter.delete('/assignments/:assignmentId', requirePermission('lms.manage_material'), asyncHandler(deleteAssignmentController));
lmsRouter.get('/assignments/:assignmentId/attachment', requirePermission('lms.view'), asyncHandler(downloadAssignmentController));
lmsRouter.post('/assignments/:assignmentId/submit', requirePermission('lms.submit'), optionalSingleFile, validateBody(submitAssignmentSchema), asyncHandler(submitAssignmentController));
lmsRouter.get('/submissions/:submissionId/download', requirePermission('lms.view'), asyncHandler(downloadSubmissionController));
lmsRouter.patch('/submissions/:submissionId/grade', requirePermission('lms.grade'), validateBody(gradeSubmissionSchema), asyncHandler(gradeSubmissionController));
