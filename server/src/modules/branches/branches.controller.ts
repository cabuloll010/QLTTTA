import type { Request, Response } from 'express';
import { sendSuccess } from '../../utils/apiResponse';
import type { AuthContext } from '../../middlewares/auth';
import {
  createBranch,
  createRoom,
  createRoomMaintenance,
  getBranch,
  listBranches,
  listRoomMaintenances,
  listRooms,
  updateBranch,
  updateRoom,
  updateRoomMaintenance,
} from './branches.service';
import type {
  BranchListQuery,
  CreateBranchInput,
  CreateRoomInput,
  CreateRoomMaintenanceInput,
  MaintenanceStatusQuery,
  RoomStatusQuery,
  UpdateBranchInput,
  UpdateRoomInput,
  UpdateRoomMaintenanceInput,
} from './branches.schema';

function authContext(req: Request): AuthContext {
  if (!req.auth) throw new Error('Branches controller requires authenticate middleware');
  return req.auth;
}

function query<T>(req: Request): T {
  return (req.validatedQuery ?? {}) as T;
}

export async function listBranchesController(req: Request, res: Response): Promise<void> {
  sendSuccess(res, { branches: await listBranches(authContext(req), query<BranchListQuery>(req)) });
}

export async function getBranchController(req: Request, res: Response): Promise<void> {
  sendSuccess(res, { branch: await getBranch(String(req.params.id)) });
}

export async function createBranchController(req: Request, res: Response): Promise<void> {
  sendSuccess(res, { branch: await createBranch(authContext(req), req.body as CreateBranchInput, req) }, undefined, 201);
}

export async function updateBranchController(req: Request, res: Response): Promise<void> {
  sendSuccess(res, { branch: await updateBranch(authContext(req), String(req.params.id), req.body as UpdateBranchInput, req) });
}

export async function listRoomsController(req: Request, res: Response): Promise<void> {
  sendSuccess(res, { rooms: await listRooms(String(req.params.id), query<RoomStatusQuery>(req)) });
}

export async function createRoomController(req: Request, res: Response): Promise<void> {
  sendSuccess(res, { room: await createRoom(authContext(req), String(req.params.id), req.body as CreateRoomInput, req) }, undefined, 201);
}

export async function updateRoomController(req: Request, res: Response): Promise<void> {
  sendSuccess(res, { room: await updateRoom(authContext(req), String(req.params.id), String(req.params.roomId), req.body as UpdateRoomInput, req) });
}

export async function listRoomMaintenancesController(req: Request, res: Response): Promise<void> {
  sendSuccess(res, { maintenances: await listRoomMaintenances(String(req.params.id), String(req.params.roomId), query<MaintenanceStatusQuery>(req)) });
}

export async function createRoomMaintenanceController(req: Request, res: Response): Promise<void> {
  sendSuccess(
    res,
    { maintenance: await createRoomMaintenance(authContext(req), String(req.params.id), String(req.params.roomId), req.body as CreateRoomMaintenanceInput, req) },
    undefined,
    201,
  );
}

export async function updateRoomMaintenanceController(req: Request, res: Response): Promise<void> {
  sendSuccess(
    res,
    {
      maintenance: await updateRoomMaintenance(
        authContext(req),
        String(req.params.id),
        String(req.params.roomId),
        String(req.params.maintenanceId),
        req.body as UpdateRoomMaintenanceInput,
        req,
      ),
    },
  );
}
