import type { Request, Response } from 'express';
import type { AuthContext } from '../../middlewares/auth';
import { sendSuccess } from '../../utils/apiResponse';
import {
  createVoucher,
  deleteVoucher,
  getVoucher,
  listVoucherOptions,
  listVouchers,
  redeemVoucher,
  updateVoucher,
  validateVoucher,
} from './vouchers.service';
import type {
  ApplyVoucherInput,
  CreateVoucherInput,
  UpdateVoucherInput,
  VoucherListQuery,
} from './vouchers.schema';

function authContext(req: Request): AuthContext {
  if (!req.auth) throw new Error('Voucher controller requires authenticate middleware');
  return req.auth;
}

export async function listVouchersController(req: Request, res: Response): Promise<void> {
  const query = req.validatedQuery as VoucherListQuery;
  const result = await listVouchers(authContext(req), query);
  sendSuccess(
    res,
    { vouchers: result.vouchers },
    {
      page: query.page,
      limit: query.limit,
      total: result.total,
      totalPages: Math.max(1, Math.ceil(result.total / query.limit)),
    },
  );
}

export async function listVoucherOptionsController(req: Request, res: Response): Promise<void> {
  sendSuccess(res, await listVoucherOptions(authContext(req)));
}

export async function getVoucherController(req: Request, res: Response): Promise<void> {
  const voucher = await getVoucher(authContext(req), String(req.params.id));
  sendSuccess(res, { voucher });
}

export async function createVoucherController(req: Request, res: Response): Promise<void> {
  const voucher = await createVoucher(authContext(req), req.body as CreateVoucherInput, req);
  sendSuccess(res, { voucher }, undefined, 201);
}

export async function updateVoucherController(req: Request, res: Response): Promise<void> {
  const voucher = await updateVoucher(authContext(req), String(req.params.id), req.body as UpdateVoucherInput, req);
  sendSuccess(res, { voucher });
}

export async function deleteVoucherController(req: Request, res: Response): Promise<void> {
  const result = await deleteVoucher(authContext(req), String(req.params.id), req);
  sendSuccess(res, result);
}

export async function validateVoucherController(req: Request, res: Response): Promise<void> {
  const result = await validateVoucher(authContext(req), req.body as ApplyVoucherInput);
  sendSuccess(res, result);
}

export async function redeemVoucherController(req: Request, res: Response): Promise<void> {
  const result = await redeemVoucher(authContext(req), req.body as ApplyVoucherInput, req);
  sendSuccess(res, result);
}
