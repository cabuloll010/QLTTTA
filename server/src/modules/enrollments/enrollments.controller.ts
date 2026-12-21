import type { Request, Response } from 'express';
import type { AuthContext } from '../../middlewares/auth';
import { sendSuccess } from '../../utils/apiResponse';
import {
  approveEnrollmentRequest,
  createEnrollment,
  createEnrollmentRequest,
  getEnrollment,
  getEnrollmentRequest,
  listEnrollmentOptions,
  listEnrollmentRequests,
  listEnrollments,
  reviewEnrollmentRequest,
} from './enrollments.service';
import type {
  ApproveRequestInput,
  CreateEnrollmentInput,
  CreateRequestInput,
  EnrollmentListQuery,
  RequestListQuery,
  ReviewRequestInput,
} from './enrollments.schema';

function authContext(req: Request): AuthContext {
  if (!req.auth) throw new Error('Enrollments controller requires authenticate middleware');
  return req.auth;
}

export async function listEnrollmentOptionsController(req: Request, res: Response): Promise<void> {
  sendSuccess(res, await listEnrollmentOptions(authContext(req)));
}

export async function listEnrollmentsController(req: Request, res: Response): Promise<void> {
  const query = req.validatedQuery as EnrollmentListQuery;
  const result = await listEnrollments(authContext(req), query);
  sendSuccess(res, { enrollments: result.enrollments }, {
    page: query.page, limit: query.limit, total: result.total,
    totalPages: Math.max(1, Math.ceil(result.total / query.limit)),
  });
}

export async function getEnrollmentController(req: Request, res: Response): Promise<void> {
  sendSuccess(res, { enrollment: await getEnrollment(authContext(req), String(req.params.id)) });
}

export async function createEnrollmentController(req: Request, res: Response): Promise<void> {
  const result = await createEnrollment(authContext(req), req.body as CreateEnrollmentInput, req);
  sendSuccess(res, { enrollment: result.enrollment }, undefined, 201);
}

export async function listEnrollmentRequestsController(req: Request, res: Response): Promise<void> {
  const query = req.validatedQuery as RequestListQuery;
  const result = await listEnrollmentRequests(authContext(req), query);
  sendSuccess(res, { requests: result.requests }, {
    page: query.page, limit: query.limit, total: result.total,
    totalPages: Math.max(1, Math.ceil(result.total / query.limit)),
  });
}

export async function getEnrollmentRequestController(req: Request, res: Response): Promise<void> {
  sendSuccess(res, { request: await getEnrollmentRequest(authContext(req), String(req.params.id)) });
}

export async function createEnrollmentRequestController(req: Request, res: Response): Promise<void> {
  const request = await createEnrollmentRequest(
    authContext(req),
    String(req.params.id),
    req.body as CreateRequestInput,
    req,
  );
  sendSuccess(res, { request }, undefined, 201);
}

export async function reviewEnrollmentRequestController(req: Request, res: Response): Promise<void> {
  const request = await reviewEnrollmentRequest(
    authContext(req),
    String(req.params.requestId),
    req.body as ReviewRequestInput,
    req,
  );
  sendSuccess(res, { request });
}

export async function approveEnrollmentRequestController(req: Request, res: Response): Promise<void> {
  const result = await approveEnrollmentRequest(
    authContext(req),
    String(req.params.requestId),
    req.body as ApproveRequestInput,
    req,
  );
  sendSuccess(res, result);
}
