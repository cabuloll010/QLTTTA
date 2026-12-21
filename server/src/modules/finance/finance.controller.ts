import type { Request, Response } from 'express';
import type { AuthContext } from '../../middlewares/auth';
import { sendSuccess } from '../../utils/apiResponse';
import type { CreateInvoiceInput, InvoiceListQuery, ReceiptEmailInput } from './finance.schema';
import { createInvoice, generateInvoicePdf, getInvoice, listInvoiceOptions, listInvoices, sendInvoiceReceipt, setInstallmentPlan } from './finance.service';

function ctx(req: Request): AuthContext {
  if (!req.auth) throw new Error('Finance controller requires authenticate middleware');
  return req.auth;
}
const param = (req: Request, name: string) => {
  const value = req.params[name];
  return Array.isArray(value) ? value[0] : value ?? '';
};
export async function listInvoicesController(req: Request, res: Response) {
  const query = req.validatedQuery as InvoiceListQuery;
  const result = await listInvoices(ctx(req), query);
  sendSuccess(res, { rows: result.rows }, { page: query.page, limit: query.limit, total: result.total, totalPages: Math.max(1, Math.ceil(result.total / query.limit)) });
}
export async function listInvoiceOptionsController(req: Request, res: Response) {
  sendSuccess(res, await listInvoiceOptions(ctx(req)));
}
export async function getInvoiceController(req: Request, res: Response) {
  sendSuccess(res, { invoice: await getInvoice(ctx(req), param(req, 'id')) });
}
export async function createInvoiceController(req: Request, res: Response) {
  sendSuccess(res, await createInvoice(ctx(req), req.body as CreateInvoiceInput, req), undefined, 201);
}
export async function setInstallmentPlanController(req: Request, res: Response) {
  const body = req.body as { installmentCount: number; firstDueDate?: string; intervalDays: number };
  sendSuccess(res, await setInstallmentPlan(ctx(req), param(req, 'id'), body, req));
}
export async function downloadInvoicePdfController(req: Request, res: Response) {
  const file = await generateInvoicePdf(ctx(req), param(req, 'id'));
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${file.fileName}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(file.bytes);
}
export async function emailInvoiceController(req: Request, res: Response) {
  sendSuccess(res, await sendInvoiceReceipt(ctx(req), param(req, 'id'), req.body as ReceiptEmailInput, req));
}
