import type { Request, Response } from 'express';
import type { AuthContext } from '../../middlewares/auth';
import { sendSuccess } from '../../utils/apiResponse';
import {
  createCourse,
  createLessonPlan,
  deleteCourse,
  deleteLessonPlan,
  getCourse,
  listCourses,
  reorderLessonPlans,
  updateCourse,
  updateLessonPlan,
} from './courses.service';
import type {
  CourseListQuery,
  CreateCourseInput,
  CreateLessonPlanInput,
  ReorderLessonPlansInput,
  UpdateCourseInput,
  UpdateLessonPlanInput,
} from './courses.schema';

function authContext(req: Request): AuthContext {
  if (!req.auth) throw new Error('Courses controller requires authenticate middleware');
  return req.auth;
}

function query<T>(req: Request): T {
  return (req.validatedQuery ?? {}) as T;
}

export async function listCoursesController(req: Request, res: Response): Promise<void> {
  sendSuccess(res, { courses: await listCourses(query<CourseListQuery>(req)) });
}

export async function getCourseController(req: Request, res: Response): Promise<void> {
  sendSuccess(res, { course: await getCourse(String(req.params.id)) });
}

export async function createCourseController(req: Request, res: Response): Promise<void> {
  sendSuccess(res, { course: await createCourse(authContext(req), req.body as CreateCourseInput, req) }, undefined, 201);
}

export async function updateCourseController(req: Request, res: Response): Promise<void> {
  sendSuccess(res, { course: await updateCourse(authContext(req), String(req.params.id), req.body as UpdateCourseInput, req) });
}

export async function deleteCourseController(req: Request, res: Response): Promise<void> {
  await deleteCourse(authContext(req), String(req.params.id), req);
  sendSuccess(res, { deleted: true });
}

export async function createLessonPlanController(req: Request, res: Response): Promise<void> {
  sendSuccess(res, { lessonPlan: await createLessonPlan(authContext(req), String(req.params.id), req.body as CreateLessonPlanInput, req) }, undefined, 201);
}

export async function updateLessonPlanController(req: Request, res: Response): Promise<void> {
  sendSuccess(res, { lessonPlan: await updateLessonPlan(authContext(req), String(req.params.id), String(req.params.planId), req.body as UpdateLessonPlanInput, req) });
}

export async function deleteLessonPlanController(req: Request, res: Response): Promise<void> {
  await deleteLessonPlan(authContext(req), String(req.params.id), String(req.params.planId), req);
  sendSuccess(res, { deleted: true });
}

export async function reorderLessonPlansController(req: Request, res: Response): Promise<void> {
  sendSuccess(res, { course: await reorderLessonPlans(authContext(req), String(req.params.id), req.body as ReorderLessonPlansInput, req) });
}
