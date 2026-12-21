import type { Request, Response } from 'express';
import type { AuthContext } from '../../middlewares/auth';
import { sendSuccess } from '../../utils/apiResponse';
import { createStudent, getStudent, listStudents, updateStudent } from './students.service';
import type { CreateStudentInput, StudentListQuery, UpdateStudentInput } from './students.schema';

function authContext(req: Request): AuthContext {
  if (!req.auth) throw new Error('Students controller requires authenticate middleware');
  return req.auth;
}

export async function listStudentsController(req: Request, res: Response): Promise<void> {
  const query = req.validatedQuery as StudentListQuery;
  const result = await listStudents(authContext(req), query);
  sendSuccess(res, { students: result.students }, {
    page: query.page, limit: query.limit, total: result.total,
    totalPages: Math.max(1, Math.ceil(result.total / query.limit)),
  });
}

export async function getStudentController(req: Request, res: Response): Promise<void> {
  const student = await getStudent(authContext(req), String(req.params.id));
  sendSuccess(res, { student });
}

export async function createStudentController(req: Request, res: Response): Promise<void> {
  const student = await createStudent(authContext(req), req.body as CreateStudentInput, req);
  sendSuccess(res, { student }, undefined, 201);
}

export async function updateStudentController(req: Request, res: Response): Promise<void> {
  const student = await updateStudent(authContext(req), String(req.params.id), req.body as UpdateStudentInput, req);
  sendSuccess(res, { student });
}
