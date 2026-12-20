import type { Request, Response } from 'express';
import { sendSuccess } from '../../utils/apiResponse';
import type { AuthContext } from '../../middlewares/auth';
import {
  createRole,
  deleteRole,
  getRole,
  listPermissions,
  listRoles,
  setUserRoles,
  updateRole,
} from './rbac.service';
import type { CreateRoleInput, SetUserRolesInput, UpdateRoleInput } from './rbac.schema';

function authContext(req: Request): AuthContext {
  if (!req.auth) throw new Error('RBAC controller requires authenticate middleware');
  return req.auth;
}

export async function listPermissionsController(_req: Request, res: Response): Promise<void> {
  sendSuccess(res, { permissions: await listPermissions() });
}

export async function listRolesController(_req: Request, res: Response): Promise<void> {
  sendSuccess(res, { roles: await listRoles() });
}

export async function getRoleController(req: Request, res: Response): Promise<void> {
  sendSuccess(res, { role: await getRole(String(req.params.id)) });
}

export async function createRoleController(req: Request, res: Response): Promise<void> {
  sendSuccess(res, { role: await createRole(authContext(req), req.body as CreateRoleInput, req) }, undefined, 201);
}

export async function updateRoleController(req: Request, res: Response): Promise<void> {
  sendSuccess(res, { role: await updateRole(authContext(req), String(req.params.id), req.body as UpdateRoleInput, req) });
}

export async function deleteRoleController(req: Request, res: Response): Promise<void> {
  await deleteRole(authContext(req), String(req.params.id), req);
  sendSuccess(res, { deleted: true });
}

export async function setUserRolesController(req: Request, res: Response): Promise<void> {
  const input = req.body as SetUserRolesInput;
  sendSuccess(res, await setUserRoles(authContext(req), String(req.params.userId), input.roleIds, req));
}
