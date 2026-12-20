import type { Prisma } from '@prisma/client';
import type { Request } from 'express';
import { prisma } from '../../config/prisma';
import type { AuthContext } from '../../middlewares/auth';
import { AppError } from '../../utils/apiResponse';
import { metaFromRequest, writeAudit } from '../audit/audit.service';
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

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTIVE_MAINTENANCE: Array<'PLANNED' | 'ONGOING'> = ['PLANNED', 'ONGOING'];

const branchSelect = {
  id: true, code: true, name: true, address: true, phone: true, email: true, isActive: true,
  createdAt: true, updatedAt: true, _count: { select: { rooms: true } },
} as const;

const roomSelect = {
  id: true, branchId: true, code: true, name: true, floor: true, capacity: true, status: true, note: true,
  createdAt: true, updatedAt: true,
} as const;

const maintenanceSelect = {
  id: true, roomId: true, startsAt: true, endsAt: true, reason: true, status: true, createdById: true,
  createdAt: true, updatedAt: true,
} as const;

interface BranchRow {
  id: string; code: string; name: string; address: string; phone: string; email: string | null;
  isActive: boolean; createdAt: Date; updatedAt: Date; _count: { rooms: number };
}

function toBranchView(row: BranchRow) {
  const { _count, ...branch } = row;
  return { ...branch, roomCount: _count.rooms };
}

function assertUuid(value: string, message: string): void {
  if (!UUID_RE.test(value)) throw new AppError(404, 'NOT_FOUND', message);
}

function mapUniqueViolation(error: unknown, code: string, message: string): never {
  if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
    throw new AppError(409, code, message);
  }
  throw error;
}

function isSerializationFailure(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2034';
}

export async function listBranches(ctx: AuthContext, query: BranchListQuery) {
  // Phạm vi: không có system.manage thì chỉ thấy chi nhánh được gán; không gán chi nhánh thì rỗng.
  if (!ctx.permissions.has('system.manage') && !ctx.branchId) return [];
  const where: Prisma.BranchWhereInput = {
    ...(ctx.permissions.has('system.manage') ? {} : { id: ctx.branchId as string }),
    ...(query.status === 'active' ? { isActive: true } : query.status === 'inactive' ? { isActive: false } : {}),
    ...(query.q
      ? {
          OR: [
            { name: { contains: query.q, mode: 'insensitive' } },
            { code: { contains: query.q, mode: 'insensitive' } },
            { address: { contains: query.q, mode: 'insensitive' } },
          ],
        }
      : {}),
  };
  const rows = await prisma.branch.findMany({ where, orderBy: { code: 'asc' }, select: branchSelect });
  return rows.map(toBranchView);
}

export async function getBranch(branchId: string) {
  assertUuid(branchId, 'Không tìm thấy chi nhánh');
  const row = await prisma.branch.findUnique({ where: { id: branchId }, select: branchSelect });
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy chi nhánh');
  return toBranchView(row);
}

export async function createBranch(ctx: AuthContext, input: CreateBranchInput, req: Request) {
  // Chi nhánh mới nằm ngoài mọi phạm vi hiện có: chỉ quản trị toàn hệ thống được tạo.
  if (!ctx.permissions.has('system.manage')) {
    throw new AppError(403, 'FORBIDDEN', 'Chỉ quản trị viên toàn hệ thống được tạo chi nhánh');
  }
  try {
    const row = await prisma.branch.create({
      data: { code: input.code, name: input.name, address: input.address, phone: input.phone, email: input.email ?? null },
      select: branchSelect,
    });
    const branch = toBranchView(row);
    await writeAudit({
      actorId: ctx.id,
      action: 'BRANCH_CREATED',
      entity: 'Branch',
      entityId: branch.id,
      after: { code: branch.code, name: branch.name, address: branch.address, phone: branch.phone, email: branch.email, isActive: branch.isActive },
      meta: metaFromRequest(req),
    });
    return branch;
  } catch (error) {
    return mapUniqueViolation(error, 'BRANCH_CODE_EXISTS', 'Mã chi nhánh đã tồn tại');
  }
}

export async function updateBranch(ctx: AuthContext, branchId: string, input: UpdateBranchInput, req: Request) {
  assertUuid(branchId, 'Không tìm thấy chi nhánh');
  const before = await prisma.branch.findUnique({ where: { id: branchId }, select: branchSelect });
  if (!before) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy chi nhánh');
  const after = toBranchView(await prisma.branch.update({ where: { id: branchId }, data: input, select: branchSelect }));
  await writeAudit({
    actorId: ctx.id,
    action: 'BRANCH_UPDATED',
    entity: 'Branch',
    entityId: branchId,
    before: { name: before.name, address: before.address, phone: before.phone, email: before.email, isActive: before.isActive },
    after: { name: after.name, address: after.address, phone: after.phone, email: after.email, isActive: after.isActive },
    meta: metaFromRequest(req),
  });
  return after;
}

async function assertBranchExists(branchId: string): Promise<void> {
  const branch = await prisma.branch.findUnique({ where: { id: branchId }, select: { id: true } });
  if (!branch) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy chi nhánh');
}

export async function listRooms(branchId: string, query: RoomStatusQuery) {
  assertUuid(branchId, 'Không tìm thấy chi nhánh');
  await assertBranchExists(branchId);
  return prisma.room.findMany({
    where: { branchId, ...(query.status ? { status: query.status } : {}) },
    orderBy: [{ floor: 'asc' }, { code: 'asc' }],
    select: roomSelect,
  });
}

export async function createRoom(ctx: AuthContext, branchId: string, input: CreateRoomInput, req: Request) {
  assertUuid(branchId, 'Không tìm thấy chi nhánh');
  try {
    const room = await prisma.$transaction(async (tx) => {
      const branch = await tx.branch.findUnique({ where: { id: branchId }, select: { id: true, isActive: true } });
      if (!branch) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy chi nhánh');
      if (!branch.isActive) throw new AppError(409, 'BRANCH_INACTIVE', 'Không thể thêm phòng vào chi nhánh đã ngưng hoạt động');
      return tx.room.create({
        data: { branchId, code: input.code, name: input.name, floor: input.floor, capacity: input.capacity, note: input.note ?? null },
        select: roomSelect,
      });
    });
    await writeAudit({
      actorId: ctx.id,
      action: 'ROOM_CREATED',
      entity: 'Room',
      entityId: room.id,
      after: { branchId, code: room.code, name: room.name, floor: room.floor, capacity: room.capacity, status: room.status },
      meta: metaFromRequest(req),
    });
    return room;
  } catch (error) {
    if (error instanceof AppError) throw error;
    return mapUniqueViolation(error, 'ROOM_CODE_EXISTS', 'Mã phòng đã tồn tại tại chi nhánh này');
  }
}

export async function updateRoom(ctx: AuthContext, branchId: string, roomId: string, input: UpdateRoomInput, req: Request) {
  assertUuid(branchId, 'Không tìm thấy chi nhánh');
  assertUuid(roomId, 'Không tìm thấy phòng trong chi nhánh này');
  const before = await prisma.room.findFirst({ where: { id: roomId, branchId }, select: roomSelect });
  if (!before) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy phòng trong chi nhánh này');
  const after = await prisma.room.update({ where: { id: roomId }, data: input, select: roomSelect });
  await writeAudit({
    actorId: ctx.id,
    action: 'ROOM_UPDATED',
    entity: 'Room',
    entityId: roomId,
    before: { name: before.name, floor: before.floor, capacity: before.capacity, status: before.status, note: before.note },
    after: { name: after.name, floor: after.floor, capacity: after.capacity, status: after.status, note: after.note },
    meta: metaFromRequest(req),
  });
  return after;
}

export async function listRoomMaintenances(branchId: string, roomId: string, query: MaintenanceStatusQuery) {
  assertUuid(branchId, 'Không tìm thấy chi nhánh');
  assertUuid(roomId, 'Không tìm thấy phòng trong chi nhánh này');
  const room = await prisma.room.findFirst({ where: { id: roomId, branchId }, select: { id: true } });
  if (!room) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy phòng trong chi nhánh này');
  return prisma.roomMaintenance.findMany({
    where: { roomId, ...(query.status ? { status: query.status } : {}) },
    orderBy: [{ startsAt: 'desc' }, { id: 'desc' }],
    select: maintenanceSelect,
  });
}

export async function createRoomMaintenance(ctx: AuthContext, branchId: string, roomId: string, input: CreateRoomMaintenanceInput, req: Request) {
  assertUuid(branchId, 'Không tìm thấy chi nhánh');
  assertUuid(roomId, 'Không tìm thấy phòng trong chi nhánh này');
  const startsAt = new Date(input.startsAt);
  const endsAt = new Date(input.endsAt);
  try {
    const maintenance = await prisma.$transaction(
      async (tx) => {
        const room = await tx.room.findFirst({ where: { id: roomId, branchId }, select: { id: true } });
        if (!room) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy phòng trong chi nhánh này');
        const overlap = await tx.roomMaintenance.findFirst({
          where: { roomId, status: { in: ACTIVE_MAINTENANCE }, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } },
          select: { id: true },
        });
        if (overlap) throw new AppError(409, 'ROOM_MAINTENANCE_OVERLAP', 'Lịch bảo trì trùng với một lịch đang hoạt động của phòng');
        return tx.roomMaintenance.create({
          data: { roomId, startsAt, endsAt, reason: input.reason, createdById: ctx.id },
          select: maintenanceSelect,
        });
      },
      { isolationLevel: 'Serializable' },
    );
    await writeAudit({
      actorId: ctx.id,
      action: 'ROOM_MAINTENANCE_CREATED',
      entity: 'RoomMaintenance',
      entityId: maintenance.id,
      after: { branchId, roomId, startsAt, endsAt, reason: maintenance.reason, status: maintenance.status },
      meta: metaFromRequest(req),
    });
    return maintenance;
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (isSerializationFailure(error)) {
      throw new AppError(409, 'ROOM_MAINTENANCE_OVERLAP', 'Lịch bảo trì trùng với một lịch đang hoạt động của phòng');
    }
    throw error;
  }
}

export async function updateRoomMaintenance(
  ctx: AuthContext,
  branchId: string,
  roomId: string,
  maintenanceId: string,
  input: UpdateRoomMaintenanceInput,
  req: Request,
) {
  assertUuid(branchId, 'Không tìm thấy chi nhánh');
  assertUuid(roomId, 'Không tìm thấy phòng trong chi nhánh này');
  assertUuid(maintenanceId, 'Không tìm thấy lịch bảo trì trong chi nhánh này');
  try {
    const { before, after } = await prisma.$transaction(
      async (tx) => {
        const current = await tx.roomMaintenance.findFirst({
          where: { id: maintenanceId, roomId, room: { branchId } },
          select: maintenanceSelect,
        });
        if (!current) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy lịch bảo trì trong chi nhánh này');

        const startsAt = input.startsAt ? new Date(input.startsAt) : current.startsAt;
        const endsAt = input.endsAt ? new Date(input.endsAt) : current.endsAt;
        if (endsAt <= startsAt) throw new AppError(400, 'VALIDATION_ERROR', 'Thời điểm kết thúc phải sau thời điểm bắt đầu');

        const nextStatus = input.status ?? current.status;
        if (ACTIVE_MAINTENANCE.includes(nextStatus as 'PLANNED' | 'ONGOING')) {
          const overlap = await tx.roomMaintenance.findFirst({
            where: { roomId, id: { not: maintenanceId }, status: { in: ACTIVE_MAINTENANCE }, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } },
            select: { id: true },
          });
          if (overlap) throw new AppError(409, 'ROOM_MAINTENANCE_OVERLAP', 'Lịch bảo trì trùng với một lịch đang hoạt động của phòng');
        }

        const updated = await tx.roomMaintenance.update({
          where: { id: maintenanceId },
          data: {
            ...(input.startsAt ? { startsAt } : {}),
            ...(input.endsAt ? { endsAt } : {}),
            ...(input.reason !== undefined ? { reason: input.reason } : {}),
            ...(input.status ? { status: input.status } : {}),
          },
          select: maintenanceSelect,
        });
        return { before: current, after: updated };
      },
      { isolationLevel: 'Serializable' },
    );
    await writeAudit({
      actorId: ctx.id,
      action: 'ROOM_MAINTENANCE_UPDATED',
      entity: 'RoomMaintenance',
      entityId: maintenanceId,
      before: { startsAt: before.startsAt, endsAt: before.endsAt, reason: before.reason, status: before.status },
      after: { startsAt: after.startsAt, endsAt: after.endsAt, reason: after.reason, status: after.status },
      meta: metaFromRequest(req),
    });
    return after;
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (isSerializationFailure(error)) {
      throw new AppError(409, 'ROOM_MAINTENANCE_OVERLAP', 'Lịch bảo trì trùng với một lịch đang hoạt động của phòng');
    }
    throw error;
  }
}
