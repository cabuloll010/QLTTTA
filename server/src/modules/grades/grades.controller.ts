import type { Request, Response } from 'express';
import { sendSuccess } from '../../utils/apiResponse';
import type { AuthContext } from '../../middlewares/auth';
import { createCommunication, listClassEnrollments, listGradeableClasses, listGrades, listStudentEnrollments, markCommunicationRead, saveGrade } from './grades.service';
import type { CommunicationInput, GradeInput, GradeListQuery } from './grades.schema';
const ctx = (req: Request): AuthContext => { if (!req.auth) throw new Error('Grades controller requires authentication'); return req.auth; };
const param = (req: Request, name: string) => { const v = req.params[name]; return Array.isArray(v) ? v[0] : v ?? ''; };
export async function gradesListController(req: Request, res: Response) { sendSuccess(res, { records: await listGrades(ctx(req), (req.validatedQuery ?? {}) as GradeListQuery) }); }
export async function classEnrollmentListController(req: Request, res: Response) { sendSuccess(res, { records: await listClassEnrollments(ctx(req), param(req, 'classId')) }); }
export async function gradeableClassesController(req: Request, res: Response) { sendSuccess(res, { classes: await listGradeableClasses(ctx(req)) }); }
export async function portalEnrollmentListController(req: Request, res: Response) { sendSuccess(res, { records: await listStudentEnrollments(ctx(req)) }); }
export async function gradeSaveController(req: Request, res: Response) { sendSuccess(res, { grade: await saveGrade(ctx(req), param(req, 'enrollmentId'), req.body as GradeInput, req) }); }
export async function communicationCreateController(req: Request, res: Response) { sendSuccess(res, { communication: await createCommunication(ctx(req), param(req, 'enrollmentId'), req.body as CommunicationInput, req) }, undefined, 201); }
export async function communicationReadController(req: Request, res: Response) { sendSuccess(res, { communication: await markCommunicationRead(ctx(req), param(req, 'communicationId')) }); }
