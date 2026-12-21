import { Router } from 'express';
import { asyncHandler } from '../../middlewares/errorHandler';
import { validateBody } from '../../middlewares/validate';
import { rateLimit } from '../../middlewares/rateLimit';
import { sendSuccess } from '../../utils/apiResponse';
import { createPublicLead, getPublicPlacementTest, listPublicBranches, listPublicCourses, submitPlacementTest } from './public.service';
import { placementSubmitSchema, publicLeadSchema } from './public.schema';

export const publicRouter = Router();
publicRouter.get('/courses', asyncHandler(async (_req, res) => sendSuccess(res, { courses: await listPublicCourses() })));
publicRouter.get('/branches', asyncHandler(async (_req, res) => sendSuccess(res, { branches: await listPublicBranches() })));

/**
 * @openapi
 * /api/public/placement-test:
 *   get:
 *     summary: Lấy đề kiểm tra xếp lớp công khai đang mở (không bao gồm đáp án)
 *     description: Trả về câu hỏi trắc nghiệm đã publish, có thể đảo câu/đáp án theo cấu hình đề. Tuyệt đối không trả correctAnswer hay explanation.
 *     tags: [Tuyển sinh công khai]
 *     responses:
 *       200: { description: Đề kiểm tra xếp lớp gồm câu hỏi, audio Listening cục bộ và thang thời gian }
 *       404: { description: PLACEMENT_TEST_UNAVAILABLE }
 */
publicRouter.get('/placement-test', asyncHandler(async (_req, res) => sendSuccess(res, { exam: await getPublicPlacementTest() })));

/**
 * @openapi
 * /api/public/placement-test/attempts:
 *   post:
 *     summary: Nộp bài kiểm tra xếp lớp công khai, chấm điểm phía server và gắn vào Lead
 *     description: Chấm điểm theo từng kỹ năng, lưu PlacementAttempt, tìm/tạo Lead theo số điện thoại trong transaction; chỉ trả kết quả của lượt làm bài hiện tại.
 *     tags: [Tuyển sinh công khai]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [examId, candidateName, candidatePhone, answers]
 *             properties:
 *               examId: { type: string, format: uuid }
 *               candidateName: { type: string, example: Nguyễn Minh Anh }
 *               candidatePhone: { type: string, example: "0901234567" }
 *               candidateEmail: { type: string, format: email }
 *               answers:
 *                 type: array
 *                 items:
 *                   type: object
 *                   required: [questionId, answer]
 *                   properties:
 *                     questionId: { type: string, format: uuid }
 *                     answer: { type: string }
 *     responses:
 *       201: { description: Kết quả chấm điểm của lượt làm bài hiện tại }
 *       400: { description: VALIDATION_ERROR }
 *       404: { description: PLACEMENT_TEST_NOT_FOUND }
 *       429: { description: RATE_LIMITED }
 */
publicRouter.post('/placement-test/attempts', rateLimit({ keyPrefix: 'public:placement-submit', windowSeconds: 15 * 60, max: 8 }), validateBody(placementSubmitSchema), asyncHandler(async (req, res) => {
  const result = await submitPlacementTest(req.body);
  sendSuccess(res, { result }, undefined, 201);
}));

publicRouter.post('/leads', rateLimit({ keyPrefix: 'public:lead', windowSeconds: 15 * 60, max: 8 }), validateBody(publicLeadSchema), asyncHandler(async (req, res) => {
  await createPublicLead(req.body);
  sendSuccess(res, { message: 'Cảm ơn bạn đã đăng ký. Trung tâm sẽ liên hệ trong thời gian sớm nhất.' }, undefined, 201);
}));
