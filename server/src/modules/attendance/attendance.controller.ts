import type { Request, Response } from 'express';
import { sendSuccess } from '../../utils/apiResponse';
import type { AuthContext } from '../../middlewares/auth';
import type { ManualAttendanceInput, SessionListQuery, SessionLogInput } from './attendance.schema';
import { checkInWithQr, listSessionAttendance, listTeacherSessions, markManual, openQr, updateSessionLog } from './attendance.service';
function ctx(req: Request): AuthContext { if (!req.auth) throw new Error('Attendance controller requires authentication'); return req.auth; }
function param(req: Request, name: string): string { const value = req.params[name]; return Array.isArray(value) ? value[0] : value ?? ''; }
export async function sessionsController(req: Request, res: Response) { const q = (req.validatedQuery ?? {}) as SessionListQuery; sendSuccess(res, { rows: await listTeacherSessions(ctx(req), q.from, q.to) }); }
export async function openQrController(req: Request, res: Response) { sendSuccess(res, await openQr(ctx(req), param(req, 'sessionId'), req), undefined, 201); }
export async function attendanceListController(req: Request, res: Response) { sendSuccess(res, { rows: await listSessionAttendance(ctx(req), param(req, 'sessionId')) }); }
export async function manualController(req: Request, res: Response) { sendSuccess(res, { attendance: await markManual(ctx(req), param(req, 'sessionId'), param(req, 'enrollmentId'), req.body as ManualAttendanceInput, req) }); }
export async function qrCheckinController(req: Request, res: Response) { const body = req.body as { sessionId: string; token: string }; sendSuccess(res, await checkInWithQr(ctx(req), body.sessionId, body.token, req), undefined, 201); }
export async function logController(req: Request, res: Response) { sendSuccess(res, { log: await updateSessionLog(ctx(req), param(req, 'sessionId'), req.body as SessionLogInput, req) }); }
