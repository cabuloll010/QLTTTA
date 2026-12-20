import type { Request, Response } from 'express';
import type { AuthContext } from '../../middlewares/auth';
import { sendSuccess } from '../../utils/apiResponse';
import {
  assetDueSummary,
  createAsset,
  createAssetLog,
  getAsset,
  listAssetLogs,
  listAssets,
  resolveAssetLog,
  updateAsset,
} from './assets.service';
import type {
  AssetListQuery,
  CreateAssetInput,
  CreateAssetLogInput,
  ResolveAssetLogInput,
  UpdateAssetInput,
} from './assets.schema';

function authContext(req: Request): AuthContext {
  if (!req.auth) throw new Error('Assets controller requires authenticate middleware');
  return req.auth;
}

function query<T>(req: Request): T {
  return (req.validatedQuery ?? {}) as T;
}

export async function listAssetsController(req: Request, res: Response): Promise<void> {
  sendSuccess(res, { assets: await listAssets(authContext(req), query<AssetListQuery>(req)) });
}

export async function getAssetController(req: Request, res: Response): Promise<void> {
  sendSuccess(res, { asset: await getAsset(authContext(req), String(req.params.id)) });
}

export async function createAssetController(req: Request, res: Response): Promise<void> {
  sendSuccess(res, { asset: await createAsset(authContext(req), req.body as CreateAssetInput, req) }, undefined, 201);
}

export async function updateAssetController(req: Request, res: Response): Promise<void> {
  sendSuccess(res, { asset: await updateAsset(authContext(req), String(req.params.id), req.body as UpdateAssetInput, req) });
}

export async function listAssetLogsController(req: Request, res: Response): Promise<void> {
  sendSuccess(res, { logs: await listAssetLogs(authContext(req), String(req.params.id)) });
}

export async function createAssetLogController(req: Request, res: Response): Promise<void> {
  sendSuccess(res, { log: await createAssetLog(authContext(req), String(req.params.id), req.body as CreateAssetLogInput, req) }, undefined, 201);
}

export async function resolveAssetLogController(req: Request, res: Response): Promise<void> {
  sendSuccess(res, {
    log: await resolveAssetLog(
      authContext(req),
      String(req.params.id),
      String(req.params.logId),
      req.body as ResolveAssetLogInput,
      req,
    ),
  });
}

export async function assetDueSummaryController(req: Request, res: Response): Promise<void> {
  sendSuccess(res, { summary: await assetDueSummary(authContext(req)) });
}
