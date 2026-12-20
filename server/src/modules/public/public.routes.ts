import { Router } from 'express';
import { asyncHandler } from '../../middlewares/errorHandler';
import { validateBody } from '../../middlewares/validate';
import { rateLimit } from '../../middlewares/rateLimit';
import { sendSuccess } from '../../utils/apiResponse';
import { createPublicLead, listPublicBranches, listPublicCourses } from './public.service';
import { publicLeadSchema } from './public.schema';

export const publicRouter = Router();
publicRouter.get('/courses', asyncHandler(async (_req, res) => sendSuccess(res, { courses: await listPublicCourses() })));
publicRouter.get('/branches', asyncHandler(async (_req, res) => sendSuccess(res, { branches: await listPublicBranches() })));
publicRouter.post('/leads', rateLimit({ keyPrefix: 'public:lead', windowSeconds: 15 * 60, max: 8 }), validateBody(publicLeadSchema), asyncHandler(async (req, res) => {
  await createPublicLead(req.body);
  sendSuccess(res, { message: 'Cảm ơn bạn đã đăng ký. Trung tâm sẽ liên hệ trong thời gian sớm nhất.' }, undefined, 201);
}));
