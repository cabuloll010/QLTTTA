import type { Request, Response } from 'express';
import type { AuthContext } from '../../middlewares/auth';
import { sendSuccess } from '../../utils/apiResponse';
import { createClass, getTimetable } from './classes.service';
import type { CreateClassInput, TimetableQuery } from './classes.schema';

function authContext(req: Request): AuthContext {
  if (!req.auth) throw new Error('Classes controller requires authenticate middleware');
  return req.auth;
}

export async function createClassController(req: Request, res: Response): Promise<void> {
  const created = await createClass(authContext(req), req.body as CreateClassInput, req);
  sendSuccess(res, { class: created }, undefined, 201);
}

export async function timetableController(req: Request, res: Response): Promise<void> {
  const data = await getTimetable(authContext(req), (req.validatedQuery ?? {}) as TimetableQuery);
  sendSuccess(res, data);
}
