import type { Request, Response } from 'express';
import type { AuthContext } from '../../middlewares/auth';
import { sendSuccess } from '../../utils/apiResponse';
import { createLeadActivity, getLead, listCounselors, listCrmBranches, listLeads, updateLead } from './crm.service';
import type { CreateLeadActivityInput, LeadListQuery, UpdateLeadInput } from './crm.schema';

function authContext(req: Request): AuthContext {
  if (!req.auth) throw new Error('CRM controller requires authenticate middleware');
  return req.auth;
}

export async function listLeadsController(req: Request, res: Response): Promise<void> {
  const query = req.validatedQuery as LeadListQuery;
  const result = await listLeads(authContext(req), query);
  sendSuccess(res, { leads: result.leads, statusCounts: result.statusCounts }, {
    page: query.page,
    limit: query.limit,
    total: result.total,
    totalPages: Math.ceil(result.total / query.limit),
  });
}

export async function listCrmBranchesController(req: Request, res: Response): Promise<void> {
  sendSuccess(res, { branches: await listCrmBranches(authContext(req)) });
}

export async function getLeadController(req: Request, res: Response): Promise<void> {
  sendSuccess(res, { lead: await getLead(authContext(req), String(req.params.id)) });
}

export async function listCounselorsController(req: Request, res: Response): Promise<void> {
  sendSuccess(res, { counselors: await listCounselors(authContext(req)) });
}

export async function updateLeadController(req: Request, res: Response): Promise<void> {
  sendSuccess(res, { lead: await updateLead(authContext(req), String(req.params.id), req.body as UpdateLeadInput, req) });
}

export async function createLeadActivityController(req: Request, res: Response): Promise<void> {
  const activity = await createLeadActivity(authContext(req), String(req.params.id), req.body as CreateLeadActivityInput, req);
  sendSuccess(res, { activity }, undefined, 201);
}
