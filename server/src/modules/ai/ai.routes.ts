import { Router } from 'express';
import { AppError } from '../../utils/apiResponse';
import { authenticate } from '../../middlewares/auth';
import { asyncHandler } from '../../middlewares/errorHandler';
import { requireAnyPermission, requirePermission } from '../../middlewares/rbac';
import { validateBody } from '../../middlewares/validate';
import { validateQuery } from '../../middlewares/validateQuery';
import { uploadSingleFile, verifyUploadedFile } from '../../middlewares/upload';
import {
  chatController,
  knowledgeCreateController,
  knowledgeDeleteController,
  knowledgeListController,
  knowledgeUpdateController,
  textToSqlController,
  textToSqlSamplesController,
  writingDraftController,
  questionGenController,
  receiptOcrController,
  attendanceOcrController,
  roadmapController,
  dropoutController,
  forecastController,
  placementAttemptsController,
  dropoutCandidatesController,
} from './ai.controller';
import { chatSchema, knowledgeCreateSchema, knowledgeListSchema, knowledgeUpdateSchema, questionGenSchema, textToSqlSchema, writingDraftSchema, ocrSchema, roadmapSchema, dropoutSchema, forecastSchema } from './ai.schema';

export const aiRouter = Router();
aiRouter.use(authenticate);

/**
 * @openapi
 * /api/ai/knowledge:
 *   get:
 *     summary: Danh sách tài liệu tri thức cho chatbot RAG
 *     tags: [AI]
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: query, name: search, schema: { type: string } }
 *       - { in: query, name: category, schema: { type: string, enum: [POLICY, COURSE, FAQ, SCHEDULE] } }
 *       - { in: query, name: page, schema: { type: integer, default: 1 } }
 *       - { in: query, name: limit, schema: { type: integer, default: 20 } }
 *     responses:
 *       200: { description: Danh sách tài liệu nội quy/khóa học }
 *       403: { description: FORBIDDEN }
 */
aiRouter.get('/knowledge', requirePermission('system.manage'), validateQuery(knowledgeListSchema), asyncHandler(knowledgeListController));

/**
 * @openapi
 * /api/ai/knowledge:
 *   post:
 *     summary: Tạo tài liệu tri thức (ghi AuditLog, tạo embedding nếu cấu hình pgvector)
 *     tags: [AI]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       201: { description: Tài liệu đã tạo }
 *       400: { description: VALIDATION_ERROR }
 *       403: { description: FORBIDDEN }
 */
aiRouter.post('/knowledge', requirePermission('system.manage'), validateBody(knowledgeCreateSchema), asyncHandler(knowledgeCreateController));

/**
 * @openapi
 * /api/ai/knowledge/{documentId}:
 *   patch:
 *     summary: Cập nhật tài liệu tri thức
 *     tags: [AI]
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: documentId, required: true, schema: { type: string, format: uuid } }]
 *     responses:
 *       200: { description: Tài liệu đã cập nhật }
 *       404: { description: NOT_FOUND }
 */
aiRouter.patch('/knowledge/:documentId', requirePermission('system.manage'), validateBody(knowledgeUpdateSchema), asyncHandler(knowledgeUpdateController));

/**
 * @openapi
 * /api/ai/knowledge/{documentId}:
 *   delete:
 *     summary: Lưu trữ mềm tài liệu tri thức
 *     tags: [AI]
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: documentId, required: true, schema: { type: string, format: uuid } }]
 *     responses:
 *       200: { description: Tài liệu đã lưu trữ }
 */
aiRouter.delete('/knowledge/:documentId', requirePermission('system.manage'), asyncHandler(knowledgeDeleteController));

/**
 * @openapi
 * /api/ai/chat:
 *   post:
 *     summary: Chatbot RAG trên KnowledgeDocument, trả nguồn trích dẫn và fallback an toàn
 *     tags: [AI]
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [question]
 *             properties:
 *               question: { type: string, minLength: 3, maxLength: 2000 }
 *     responses:
 *       200: { description: Câu trả lời kèm nguồn tài liệu }
 *       400: { description: VALIDATION_ERROR }
 *       403: { description: FORBIDDEN }
 */
aiRouter.post('/chat', requireAnyPermission(['ai.chatbot', 'system.manage']), validateBody(chatSchema), asyncHandler(chatController));

/**
 * @openapi
 * /api/ai/text-to-sql/samples:
 *   get:
 *     summary: 8 câu hỏi mẫu cho Trợ lý AI Text-to-SQL
 *     tags: [AI]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: Danh sách câu hỏi mẫu }
 */
aiRouter.get('/text-to-sql/samples', requireAnyPermission(['ai.text_to_sql', 'system.manage']), asyncHandler(textToSqlSamplesController));

/**
 * @openapi
 * /api/ai/text-to-sql:
 *   post:
 *     summary: Sinh SQL chỉ đọc trên 8 view v_ai_* qua pool ai_readonly, trả bảng và gợi ý biểu đồ
 *     tags: [AI]
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [question]
 *             properties:
 *               question: { type: string, minLength: 5, maxLength: 1000 }
 *     responses:
 *       200: { description: Kết quả truy vấn hoặc fallback an toàn }
 *       400: { description: AI_SQL_BLOCKED hoặc VALIDATION_ERROR }
 *       403: { description: FORBIDDEN }
 */
aiRouter.post('/text-to-sql', requireAnyPermission(['ai.text_to_sql', 'system.manage']), validateBody(textToSqlSchema), asyncHandler(textToSqlController));

/**
 * @openapi
 * /api/ai/writing-draft:
 *   post:
 *     summary: AI chấm nháp bài Writing theo rubric 4 tiêu chí, lưu aiDraftFeedback chờ giảng viên duyệt
 *     tags: [AI]
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [submissionId]
 *             properties:
 *               submissionId: { type: string, format: uuid }
 *     responses:
 *       200: { description: Bản nháp AI gồm điểm gợi ý, nhận xét từng tiêu chí và gạch lỗi }
 *       400: { description: VALIDATION_ERROR hoặc bài quá ngắn/không phải Writing }
 *       403: { description: FORBIDDEN hoặc ngoài lớp phụ trách }
 *       404: { description: NOT_FOUND }
 */
aiRouter.post('/writing-draft', requireAnyPermission(['ai.writing_assist', 'lms.grade', 'system.manage']), validateBody(writingDraftSchema), asyncHandler(writingDraftController));

/**
 * @openapi
 * /api/ai/questions/generate:
 *   post:
 *     summary: Sinh câu hỏi trắc nghiệm vào QuestionBank ở trạng thái DRAFT để giảng viên duyệt
 *     tags: [AI]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       201: { description: Danh sách câu hỏi đã lưu ở trạng thái Nháp }
 *       400: { description: VALIDATION_ERROR }
 *       403: { description: FORBIDDEN }
 */
aiRouter.post('/questions/generate', requireAnyPermission(['ai.question_gen', 'lms.manage_exam', 'system.manage']), validateBody(questionGenSchema), asyncHandler(questionGenController));

/**
 * @openapi
 * /api/ai/ocr/payments/{paymentId}:
 *   post:
 *     summary: OCR biên lai chuyển khoản vào nháp, không xác nhận thanh toán
 *     tags: [AI]
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: paymentId, required: true, schema: { type: string, format: uuid } }]
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema: { type: object, required: [file], properties: { file: { type: string, format: binary } } }
 *     responses:
 *       200: { description: OCR draft requiring accountant review }
 *       400: { description: INVALID_FILE_TYPE / VALIDATION_ERROR }
 *       403: { description: FORBIDDEN }
 *       413: { description: FILE_TOO_LARGE }
 */
aiRouter.post('/ocr/payments/:paymentId', requireAnyPermission(['ai.ocr', 'system.manage']), uploadSingleFile, asyncHandler(async (req, res) => {
  const parsed = ocrSchema.safeParse({ kind: 'PAYMENT_RECEIPT', paymentId: req.params.paymentId });
  if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', 'Mã giao dịch không hợp lệ');
  req.verifiedUpload = await verifyUploadedFile(req.file);
  await receiptOcrController(req, res);
}));

/**
 * @openapi
 * /api/ai/ocr/attendance:
 *   post:
 *     summary: OCR phiếu điểm danh giấy thành bản nháp, không ghi Attendance
 *     tags: [AI]
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema: { type: object, required: [file], properties: { file: { type: string, format: binary } } }
 *     responses:
 *       201: { description: Attendance OCR draft for manual review }
 *       400: { description: INVALID_FILE_TYPE / VALIDATION_ERROR }
 *       403: { description: FORBIDDEN }
 *       413: { description: FILE_TOO_LARGE }
 */
aiRouter.post('/ocr/attendance', requireAnyPermission(['ai.ocr', 'system.manage']), uploadSingleFile, asyncHandler(async (req, res) => {
  req.verifiedUpload = await verifyUploadedFile(req.file);
  await attendanceOcrController(req, res);
}));

/** @openapi
 * /api/ai/roadmap:
 *   post:
 *     summary: Gợi ý lộ trình từ kết quả Placement Test và khóa học có thật
 *     tags: [AI]
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Lộ trình tham khảo, khóa gắn bằng ID thật và trạng thái DRAFT }, 403: { description: FORBIDDEN } }
 */
aiRouter.get('/roadmap/attempts', requireAnyPermission(['ai.forecast', 'system.manage']), asyncHandler(placementAttemptsController));
aiRouter.post('/roadmap', requireAnyPermission(['ai.forecast', 'system.manage']), validateBody(roadmapSchema), asyncHandler(roadmapController));

/** @openapi
 * /api/ai/dropout-risk:
 *   post:
 *     summary: Tính điểm nguy cơ bỏ học deterministic 0–100 kèm gợi ý can thiệp
 *     tags: [AI]
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Risk score tính từ chuyên cần, bài trễ, biến động điểm }, 403: { description: FORBIDDEN } }
 */
aiRouter.get('/dropout-risk/candidates', requireAnyPermission(['ai.dropout_risk', 'system.manage']), asyncHandler(dropoutCandidatesController));
aiRouter.post('/dropout-risk', requireAnyPermission(['ai.dropout_risk', 'system.manage']), validateBody(dropoutSchema), asyncHandler(dropoutController));

/** @openapi
 * /api/ai/forecast:
 *   get:
 *     summary: Forecast doanh thu baseline và tỷ lệ lấp đầy từ dữ liệu thật
 *     tags: [AI]
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: query, name: branchId, schema: { type: string, format: uuid } }, { in: query, name: months, schema: { type: integer, minimum: 3, maximum: 12, default: 6 } }]
 *     responses: { 200: { description: Dự báo baseline thống kê kèm giải thích }, 403: { description: FORBIDDEN } }
 */
aiRouter.get('/forecast', requireAnyPermission(['ai.forecast', 'system.manage']), validateQuery(forecastSchema), asyncHandler(forecastController));
