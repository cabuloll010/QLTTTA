import { Router } from 'express';
import { authenticate } from '../../middlewares/auth';
import { asyncHandler } from '../../middlewares/errorHandler';
import { requirePermission } from '../../middlewares/rbac';
import { validateBody } from '../../middlewares/validate';
import { validateQuery } from '../../middlewares/validateQuery';
import { optionalSingleFile, uploadSingleFile } from '../../middlewares/upload';
import { normalizeQuestionBody } from './exams.service';
import {
  attemptGetController,
  attemptListForStudentController,
  attemptSaveController,
  attemptStartController,
  attemptSubmitController,
  examAttemptsController,
  examCreateController,
  examDeleteController,
  examListController,
  examUpdateController,
  proctorEventController,
  questionAudioController,
  questionCreateController,
  questionDeleteController,
  questionListController,
  questionUpdateController,
} from './exams.controller';
import {
  attemptIdSchema,
  examCreateSchema,
  examIdSchema,
  examListSchema,
  examUpdateSchema,
  proctorEventSchema,
  questionCreateSchema,
  questionIdSchema,
  questionListSchema,
  questionUpdateSchema,
  saveAnswersSchema,
} from './exams.schema';
export const examsRouter = Router();
examsRouter.use(authenticate);

/** @openapi
 * /api/lms/question-bank:
 *   get:
 *     summary: Tìm kiếm ngân hàng câu hỏi
 *     tags: [Ngân hàng câu hỏi & Thi trực tuyến]
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Câu hỏi theo kỹ năng, cấp độ và trạng thái } }
 */
examsRouter.get('/question-bank', requirePermission('lms.manage_exam'), validateQuery(questionListSchema), asyncHandler(questionListController));
/** @openapi
 * /api/lms/question-bank:
 *   post:
 *     summary: Tạo câu hỏi; câu Listening bắt buộc có audio MP3/WAV (magic bytes, tối đa 10MB)
 *     tags: [Ngân hàng câu hỏi & Thi trực tuyến]
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               skill: { type: string }
 *               level: { type: string }
 *               difficulty: { type: integer, minimum: 1, maximum: 5 }
 *               prompt: { type: string }
 *               options: { type: string, description: JSON array }
 *               correctAnswer: { type: string }
 *               explanation: { type: string }
 *               file: { type: string, format: binary }
 *     responses: { 201: { description: Câu hỏi đã tạo }, 400: { description: Validation or file type error }, 413: { description: File too large } }
 */
examsRouter.post('/question-bank', requirePermission('lms.manage_exam'), optionalSingleFile, (req, _res, next) => { if (req.is('multipart/form-data')) req.body = normalizeQuestionBody((req.body ?? {}) as Record<string, unknown>); next(); }, validateBody(questionCreateSchema), asyncHandler(questionCreateController));
examsRouter.put('/question-bank/:questionId', requirePermission('lms.manage_exam'), optionalSingleFile, (req, _res, next) => { if (req.is('multipart/form-data')) req.body = normalizeQuestionBody((req.body ?? {}) as Record<string, unknown>); next(); }, validateBody(questionUpdateSchema), asyncHandler(questionUpdateController));
examsRouter.delete('/question-bank/:questionId', requirePermission('lms.manage_exam'), asyncHandler(questionDeleteController));
/** @openapi
 * /api/lms/question-audio/{fileName}:
 *   get:
 *     summary: Phát audio câu hỏi qua route xác thực, hỗ trợ HTTP Range
 *     tags: [Ngân hàng câu hỏi & Thi trực tuyến]
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Audio được kiểm tra quyền }, 206: { description: Một phần audio theo Range }, 403: { description: Không có quyền } }
 */
examsRouter.get('/question-audio/:fileName', requirePermission('lms.view'), asyncHandler(questionAudioController));
examsRouter.get('/exams', requirePermission('lms.view'), validateQuery(examListSchema), asyncHandler(examListController));
examsRouter.post('/exams', requirePermission('lms.manage_exam'), validateBody(examCreateSchema), asyncHandler(examCreateController));
examsRouter.patch('/exams/:examId', requirePermission('lms.manage_exam'), validateBody(examUpdateSchema), asyncHandler(examUpdateController));
examsRouter.delete('/exams/:examId', requirePermission('lms.manage_exam'), asyncHandler(examDeleteController));
examsRouter.get('/exams/:examId/attempts', requirePermission('lms.manage_exam'), asyncHandler(examAttemptsController));
examsRouter.post('/exams/:examId/start', requirePermission('lms.take_exam'), asyncHandler(attemptStartController));
examsRouter.get('/attempts', requirePermission('lms.take_exam'), asyncHandler(attemptListForStudentController));
examsRouter.get('/attempts/:attemptId', requirePermission('lms.view'), asyncHandler(attemptGetController));
examsRouter.put('/attempts/:attemptId/answers', requirePermission('lms.take_exam'), validateBody(saveAnswersSchema), asyncHandler(attemptSaveController));
examsRouter.post('/attempts/:attemptId/submit', requirePermission('lms.take_exam'), asyncHandler(attemptSubmitController));
examsRouter.post('/attempts/:attemptId/proctor-events', requirePermission('lms.take_exam'), validateBody(proctorEventSchema), asyncHandler(proctorEventController));
export const examParamSchemas = { examIdSchema, attemptIdSchema, questionIdSchema };
