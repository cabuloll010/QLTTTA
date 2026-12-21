import type { Request, Response } from 'express';
import type { AuthContext } from '../../middlewares/auth';
import { sendSuccess } from '../../utils/apiResponse';
import { exportReport, getRoleDashboard } from './reports.service';
import type { DashboardQuery, ExportQuery, ExportType } from './reports.schema';
function ctx(req: Request): AuthContext { if (!req.auth) throw new Error('Reports controller requires authentication'); return req.auth; }
const param = (req: Request, key: string) => { const value = req.params[key]; return Array.isArray(value) ? value[0] : value ?? ''; };
export async function dashboardController(req: Request, res: Response) { sendSuccess(res, await getRoleDashboard(ctx(req), (req.validatedQuery ?? {}) as DashboardQuery)); }
export async function reportExportController(req: Request, res: Response) {
  const result = await exportReport(ctx(req), param(req, 'type') as ExportType, req.validatedQuery as ExportQuery, req);
  res.setHeader('Content-Type', result.mimeType);
  res.setHeader('Content-Disposition', `attachment; filename="${result.fileName}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Report-Rows', String(result.rows));
  res.send(result.bytes);
}
