import type { Request, Response } from 'express';
import type { AuthContext } from '../../middlewares/auth';
import { sendSuccess } from '../../utils/apiResponse';
import { createVietQr, listOverdueInvoices, listRefundRequests, receiveVietQrWebhook, requestRefund, reviewRefund, simulateVietQr } from './payments.service';
import type { RefundInput, VietQrInput, WebhookInput } from './payments.schema';

function ctx(req: Request): AuthContext { if (!req.auth) throw new Error('Payments controller requires authentication'); return req.auth; }
const param = (req: Request, name: string) => { const value = req.params[name]; return Array.isArray(value) ? value[0] : value ?? ''; };
export async function createVietQrController(req: Request, res: Response) { sendSuccess(res, await createVietQr(ctx(req), param(req, 'id'), req.body as VietQrInput, req), undefined, 201); }
export async function webhookController(req: Request, res: Response) {
  const signature = req.get('x-vietqr-signature') ?? undefined;
  sendSuccess(res, await receiveVietQrWebhook(req.body as WebhookInput, req, signature));
}
export async function simulateWebhookController(req: Request, res: Response) { sendSuccess(res, await simulateVietQr(ctx(req), req.body as WebhookInput, req)); }
export async function overdueController(req: Request, res: Response) { sendSuccess(res, await listOverdueInvoices(ctx(req))); }
export async function listRefundsController(req: Request, res: Response) { sendSuccess(res, { rows: await listRefundRequests(ctx(req)) }); }
export async function requestRefundController(req: Request, res: Response) { sendSuccess(res, { refund: await requestRefund(ctx(req), param(req, 'id'), req.body as RefundInput, req) }, undefined, 201); }
export async function approveRefundController(req: Request, res: Response) { sendSuccess(res, { refund: await reviewRefund(ctx(req), param(req, 'id'), true, (req.body as { note?: string }).note, req) }); }
export async function rejectRefundController(req: Request, res: Response) { sendSuccess(res, { refund: await reviewRefund(ctx(req), param(req, 'id'), false, (req.body as { note?: string }).note, req) }); }
