import type { Request, Response } from 'express';
import type { AuthContext } from '../../middlewares/auth';
import { sendSuccess } from '../../utils/apiResponse';
import { adjustPayroll, finalizePayrolls, generateTeachingLogs, listPayrolls, listTeachingLogs, transitionPayrollStatus, updateTeachingLog } from './payroll.service';
import type { PayrollAdjustInput, PayrollListQuery, TeachingLogGenerateInput, TeachingLogUpdateInput } from './payroll.schema';
import type { z } from 'zod';
type StatusInput = z.infer<typeof import('./payroll.schema').payrollStatusSchema>;
import type { payrollStatusSchema } from './payroll.schema';
function ctx(req: Request): AuthContext { if (!req.auth) throw new Error('Payroll controller requires authenticate middleware'); return req.auth; }
const param = (req: Request, name: string) => { const value = req.params[name]; return Array.isArray(value) ? value[0] : value ?? ''; };
export async function listTeachingLogsController(req: Request, res: Response) { const q = (req.validatedQuery ?? {}) as PayrollListQuery; const result = await listTeachingLogs(ctx(req), q); sendSuccess(res, { rows: result.rows }, { page: q.page, limit: q.limit, total: result.total, totalPages: Math.max(1, Math.ceil(result.total / q.limit)) }); }
export async function generateTeachingLogsController(req: Request, res: Response) { sendSuccess(res, await generateTeachingLogs(ctx(req), req.body as TeachingLogGenerateInput, req), undefined, 201); }
export async function updateTeachingLogController(req: Request, res: Response) { sendSuccess(res, { log: await updateTeachingLog(ctx(req), param(req, 'logId'), req.body as TeachingLogUpdateInput, req) }); }
export async function listPayrollsController(req: Request, res: Response) { const q = (req.validatedQuery ?? {}) as PayrollListQuery; const result = await listPayrolls(ctx(req), q); sendSuccess(res, { rows: result.rows }, { page: q.page, limit: q.limit, total: result.total, totalPages: Math.max(1, Math.ceil(result.total / q.limit)) }); }
export async function finalizePayrollsController(req: Request, res: Response) { sendSuccess(res, await finalizePayrolls(ctx(req), req.body as { monthKey: string; branchId?: string }, req)); }
export async function adjustPayrollController(req: Request, res: Response) { sendSuccess(res, { payroll: await adjustPayroll(ctx(req), param(req, 'payrollId'), req.body as PayrollAdjustInput, req) }); }
export async function transitionPayrollStatusController(req: Request, res: Response) { sendSuccess(res, await transitionPayrollStatus(ctx(req), req.body as StatusInput, req)); }
export type { payrollStatusSchema };
