import type { Request, Response } from 'express';
import { sendSuccess } from '../../utils/apiResponse';
import type { AuthContext } from '../../middlewares/auth';
import { listAuditActors, listAuditLogs, listSessions, revokeSession } from './audit.service';
import type { AuditQuery, RevokeSessionInput, SessionsQuery } from './audit.schema';

function authContext(req: Request): AuthContext {
  if (!req.auth) throw new Error('Audit controller requires authenticate middleware');
  return req.auth;
}

export async function listAuditLogsController(req: Request, res: Response): Promise<void> {
  const query = req.validatedQuery as AuditQuery;
  const result = await listAuditLogs(query);
  sendSuccess(res, { items: result.items }, {
    page: query.page,
    limit: query.limit,
    total: result.total,
    totalPages: Math.ceil(result.total / query.limit),
  });
}

export async function listAuditActorsController(_req: Request, res: Response): Promise<void> {
  sendSuccess(res, { actors: await listAuditActors() });
}

export async function listSessionsController(req: Request, res: Response): Promise<void> {
  const query = req.validatedQuery as SessionsQuery;
  const sessions = await listSessions(authContext(req), query.userId);
  sendSuccess(res, { sessions });
}

export async function revokeSessionController(req: Request, res: Response): Promise<void> {
  const input = req.body as RevokeSessionInput;
  const result = await revokeSession(authContext(req), input.sessionId, req);
  sendSuccess(res, result);
}
