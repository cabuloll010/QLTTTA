import { Router } from 'express';
import { authenticate } from '../../middlewares/auth';
import { asyncHandler } from '../../middlewares/errorHandler';
import { requirePermission } from '../../middlewares/rbac';
import { validateBody } from '../../middlewares/validate';
import { validateQuery } from '../../middlewares/validateQuery';
import { classEnrollmentListController, communicationCreateController, communicationReadController, gradeableClassesController, gradesListController, portalEnrollmentListController, gradeSaveController } from './grades.controller';
import { communicationInputSchema, gradeInputSchema, gradeListQuerySchema } from './grades.schema';

export const gradesRouter = Router();
gradesRouter.use(authenticate);
/** @openapi
 * /api/lms/grades:
 *   get:
 *     summary: Bảng điểm và sổ liên lạc trong phạm vi học viên/giảng viên
 *     tags: [Bảng điểm & Sổ liên lạc]
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: query, name: enrollmentId, schema: { type: string, format: uuid } }
 *       - { in: query, name: classId, schema: { type: string, format: uuid } }
 *     responses: { 200: { description: Bảng điểm bốn kỹ năng, biểu đồ và nhận xét } }
 */
gradesRouter.get('/classes', requirePermission('lms.grade'), asyncHandler(gradeableClassesController));
gradesRouter.get('/mine/enrollments', requirePermission('lms.view'), asyncHandler(portalEnrollmentListController));
gradesRouter.get('/classes/:classId/enrollments', requirePermission('lms.grade'), asyncHandler(classEnrollmentListController));
gradesRouter.get('/', requirePermission('lms.view'), validateQuery(gradeListQuerySchema), asyncHandler(gradesListController));
gradesRouter.put('/:enrollmentId', requirePermission('lms.grade'), validateBody(gradeInputSchema), asyncHandler(gradeSaveController));
gradesRouter.post('/:enrollmentId/communications', requirePermission('lms.grade'), validateBody(communicationInputSchema), asyncHandler(communicationCreateController));
gradesRouter.patch('/communications/:communicationId/read', requirePermission('lms.view'), asyncHandler(communicationReadController));
