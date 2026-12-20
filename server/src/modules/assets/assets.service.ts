import type { Prisma } from '@prisma/client';
import type { Request } from 'express';
import { prisma } from '../../config/prisma';
import type { AuthContext } from '../../middlewares/auth';
import { canAccess } from '../../middlewares/scopeGuard';
import { AppError } from '../../utils/apiResponse';
import { metaFromRequest, writeAudit } from '../audit/audit.service';
import type {
  AssetListQuery,
  CreateAssetInput,
  CreateAssetLogInput,
  ResolveAssetLogInput,
  UpdateAssetInput,
} from './assets.schema';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY_MS = 86_400_000;

const assetSelect = {
  id: true,
  roomId: true,
  code: true,
  name: true,
  category: true,
  serialNumber: true,
  purchaseDate: true,
  purchasePrice: true,
  nextMaintainAt: true,
  status: true,
  note: true,
  createdAt: true,
  updatedAt: true,
  room: { select: { id: true, code: true, name: true, floor: true, branchId: true, branch: { select: { id: true, name: true, code: true } } } },
} as const;

const logSelect = {
  id: true,
  assetId: true,
  reporterId: true,
  issue: true,
  resolution: true,
  cost: true,
  repairedAt: true,
  createdAt: true,
} as const;

type AssetRow = Prisma.AssetGetPayload<{ select: typeof assetSelect }>;

function assertUuid(value: string, message: string): void {
  if (!UUID_RE.test(value)) throw new AppError(404, 'NOT_FOUND', message);
}

/** Phạm vi chi nhánh: system.manage xem tất cả, còn lại chỉ chi nhánh được gán. */
function branchFilter(ctx: AuthContext): Prisma.AssetWhereInput {
  if (ctx.permissions.has('system.manage')) return {};
  if (!ctx.branchId) return { id: { in: [] } };
  return { room: { branchId: ctx.branchId } };
}

function dueRange(due: NonNullable<AssetListQuery['due']>): Prisma.AssetWhereInput {
  const now = new Date();
  const horizon = new Date(now.getTime() + (due === 'due7' ? 7 : 30) * DAY_MS);
  if (due === 'overdue') return { nextMaintainAt: { lt: now } };
  return { nextMaintainAt: { gte: now, lte: horizon } };
}

function toView(row: AssetRow) {
  const now = Date.now();
  const dueAt = row.nextMaintainAt?.getTime() ?? null;
  const dueState = dueAt === null ? 'NONE' : dueAt < now ? 'OVERDUE' : dueAt - now <= 30 * DAY_MS ? 'DUE_SOON' : 'OK';
  return { ...row, dueState, purchasePrice: row.purchasePrice === null ? null : row.purchasePrice.toString() };
}

async function loadAssetForScope(id: string) {
  const row = await prisma.asset.findUnique({ where: { id }, select: assetSelect });
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy tài sản');
  return row;
}

/** Chống IDOR: người dùng phải có phạm vi tới chi nhánh của phòng được chỉ định. Ghi AUTHZ_DENIED khi từ chối. */
async function assertRoomInScope(ctx: AuthContext, branchId: string, req: Request | null, entityId: string | null): Promise<void> {
  if (canAccess(ctx, { branchId }, 'BRANCH')) return;
  await writeAudit({
    actorId: ctx.id,
    action: 'AUTHZ_DENIED',
    entity: 'Asset',
    entityId,
    after: { reason: 'OUT_OF_SCOPE', scopeMode: 'BRANCH', method: req?.method ?? 'GET', path: req?.originalUrl ?? null },
    meta: req ? metaFromRequest(req) : undefined,
  });
  throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền truy cập tài sản ở phòng này');
}

async function assertRoomExists(roomId: string) {
  const room = await prisma.room.findUnique({ where: { id: roomId }, select: { id: true, branchId: true } });
  if (!room) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy phòng học');
  return room;
}

export async function listAssets(ctx: AuthContext, query: AssetListQuery) {
  const where: Prisma.AssetWhereInput = {
    AND: [
      branchFilter(ctx),
      ...(query.branchId ? [{ room: { branchId: query.branchId } }] : []),
      ...(query.roomId ? [{ roomId: query.roomId }] : []),
      ...(query.status ? [{ status: query.status }] : []),
      ...(query.due ? [dueRange(query.due)] : []),
      ...(query.q
        ? [{ OR: [
            { name: { contains: query.q, mode: 'insensitive' as const } },
            { code: { contains: query.q, mode: 'insensitive' as const } },
            { serialNumber: { contains: query.q, mode: 'insensitive' as const } },
          ] }]
        : []),
    ],
  };
  const rows = await prisma.asset.findMany({ where, orderBy: [{ room: { floor: 'asc' } }, { code: 'asc' }], select: assetSelect });
  return rows.map(toView);
}

export async function getAsset(ctx: AuthContext, assetId: string) {
  assertUuid(assetId, 'Không tìm thấy tài sản');
  const row = await loadAssetForScope(assetId);
  await assertRoomInScope(ctx, row.room.branchId, null, assetId);
  return toView(row);
}

export async function createAsset(ctx: AuthContext, input: CreateAssetInput, req: Request) {
  const room = await assertRoomExists(input.roomId);
  await assertRoomInScope(ctx, room.branchId, req, null);
  try {
    const meta = metaFromRequest(req);
    const row = await prisma.$transaction(async (tx) => {
      const created = await tx.asset.create({
        data: {
          roomId: input.roomId,
          code: input.code,
          name: input.name,
          category: input.category,
          serialNumber: input.serialNumber ?? null,
          purchaseDate: input.purchaseDate ? new Date(input.purchaseDate) : null,
          purchasePrice: input.purchasePrice ?? null,
          nextMaintainAt: input.nextMaintainAt ? new Date(input.nextMaintainAt) : null,
          status: input.status ?? 'GOOD',
          note: input.note ?? null,
        },
        select: assetSelect,
      });
      await tx.auditLog.create({
        data: {
          actorId: ctx.id,
          action: 'ASSET_CREATED',
          entity: 'Asset',
          entityId: created.id,
          afterJson: { code: created.code, name: created.name, roomId: created.roomId, branchId: room.branchId, status: created.status, nextMaintainAt: created.nextMaintainAt },
          ipAddress: meta.ipAddress ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });
      return created;
    });
    return toView(row);
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
      throw new AppError(409, 'ASSET_CODE_EXISTS', 'Mã tài sản đã tồn tại');
    }
    throw error;
  }
}

export async function updateAsset(ctx: AuthContext, assetId: string, input: UpdateAssetInput, req: Request) {
  assertUuid(assetId, 'Không tìm thấy tài sản');
  const meta = metaFromRequest(req);
  return prisma.$transaction(async (tx) => {
    const before = await tx.asset.findUnique({ where: { id: assetId }, select: assetSelect });
    if (!before) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy tài sản');
    // Phạm vi phòng cũ: người dùng phải được quyền trên chi nhánh đang chứa tài sản.
    await assertRoomInScope(ctx, before.room.branchId, req, assetId);

    let targetRoomId = before.roomId;
    let newBranchId = before.room.branchId;
    if (input.roomId && input.roomId !== before.roomId) {
      // Phạm vi phòng mới: không được chuyển tài sản sang chi nhánh ngoài phạm vi.
      const target = await tx.room.findUnique({ where: { id: input.roomId }, select: { id: true, branchId: true } });
      if (!target) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy phòng học');
      await assertRoomInScope(ctx, target.branchId, req, assetId);
      targetRoomId = target.id;
      newBranchId = target.branchId;
    }

    const after = await tx.asset.update({
      where: { id: assetId },
      data: {
        roomId: targetRoomId,
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.category !== undefined ? { category: input.category } : {}),
        ...(input.serialNumber !== undefined ? { serialNumber: input.serialNumber } : {}),
        ...(input.purchaseDate !== undefined ? { purchaseDate: input.purchaseDate ? new Date(input.purchaseDate) : null } : {}),
        ...(input.purchasePrice !== undefined ? { purchasePrice: input.purchasePrice } : {}),
        ...(input.nextMaintainAt !== undefined ? { nextMaintainAt: input.nextMaintainAt ? new Date(input.nextMaintainAt) : null } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.note !== undefined ? { note: input.note } : {}),
      },
      select: assetSelect,
    });

    await tx.auditLog.create({
      data: {
        actorId: ctx.id,
        action: 'ASSET_UPDATED',
        entity: 'Asset',
        entityId: assetId,
        beforeJson: { roomId: before.roomId, branchId: before.room.branchId, status: before.status, nextMaintainAt: before.nextMaintainAt, name: before.name },
        afterJson: { roomId: after.roomId, branchId: newBranchId, status: after.status, nextMaintainAt: after.nextMaintainAt, name: after.name },
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
      },
    });
    return toView(after);
  });
}


export async function listAssetLogs(ctx: AuthContext, assetId: string) {
  assertUuid(assetId, 'Không tìm thấy tài sản');
  const asset = await loadAssetForScope(assetId);
  await assertRoomInScope(ctx, asset.room.branchId, null, assetId);
  return prisma.assetMaintenanceLog.findMany({ where: { assetId }, orderBy: { createdAt: 'desc' }, select: logSelect });
}

export async function createAssetLog(ctx: AuthContext, assetId: string, input: CreateAssetLogInput, req: Request) {
  assertUuid(assetId, 'Không tìm thấy tài sản');
  const asset = await loadAssetForScope(assetId);
  await assertRoomInScope(ctx, asset.room.branchId, req, assetId);
  const meta = metaFromRequest(req);
  return prisma.$transaction(async (tx) => {
    const log = await tx.assetMaintenanceLog.create({
      data: { assetId, reporterId: ctx.id, issue: input.issue },
      select: logSelect,
    });
    const updated = await tx.asset.update({ where: { id: assetId }, data: { status: input.markAs }, select: { id: true, status: true } });
    await tx.auditLog.create({
      data: {
        actorId: ctx.id,
        action: 'ASSET_ISSUE_REPORTED',
        entity: 'AssetMaintenanceLog',
        entityId: log.id,
        beforeJson: { assetStatus: asset.status },
        afterJson: { assetId, issue: log.issue, assetStatus: updated.status },
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
      },
    });
    return log;
  });
}

export async function resolveAssetLog(ctx: AuthContext, assetId: string, logId: string, input: ResolveAssetLogInput, req: Request) {
  assertUuid(assetId, 'Không tìm thấy tài sản');
  assertUuid(logId, 'Không tìm thấy nhật ký sửa chữa');
  const asset = await loadAssetForScope(assetId);
  await assertRoomInScope(ctx, asset.room.branchId, req, assetId);
  const exists = await prisma.assetMaintenanceLog.findFirst({ where: { id: logId, assetId }, select: { id: true } });
  if (!exists) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy nhật ký sửa chữa');

  const repairedAt = new Date();
  const meta = metaFromRequest(req);
  return prisma.$transaction(async (tx) => {
    // Điều kiện repairedAt: null trong updateMany chống hai yêu cầu đồng thời cùng ghi nhận sửa xong.
    const claimed = await tx.assetMaintenanceLog.updateMany({
      where: { id: logId, assetId, repairedAt: null },
      data: { resolution: input.resolution, cost: input.cost, repairedAt },
    });
    if (claimed.count === 0) throw new AppError(409, 'LOG_ALREADY_RESOLVED', 'Sự cố này đã được ghi nhận sửa xong');
    const updatedLog = await tx.assetMaintenanceLog.findUniqueOrThrow({ where: { id: logId }, select: logSelect });
    await tx.asset.update({
      where: { id: assetId },
      data: {
        status: 'GOOD',
        ...(input.nextMaintainAt ? { nextMaintainAt: new Date(input.nextMaintainAt) } : {}),
      },
      select: { id: true },
    });
    await tx.auditLog.create({
      data: {
        actorId: ctx.id,
        action: 'ASSET_REPAIR_RESOLVED',
        entity: 'AssetMaintenanceLog',
        entityId: logId,
        beforeJson: { assetStatus: asset.status, repairedAt: null },
        afterJson: { assetId, assetStatus: 'GOOD', cost: input.cost, repairedAt: repairedAt.toISOString(), nextMaintainAt: input.nextMaintainAt ?? null },
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
      },
    });
    return updatedLog;
  });
}

/** Tóm tắt cảnh báo bảo trì theo phạm vi chi nhánh, phục vụ thẻ cảnh báo trên UI. */
export async function assetDueSummary(ctx: AuthContext) {
  const rows = await listAssets(ctx, {});
  return {
    total: rows.length,
    overdue: rows.filter((row) => row.dueState === 'OVERDUE').length,
    dueSoon: rows.filter((row) => row.dueState === 'DUE_SOON').length,
    needRepair: rows.filter((row) => row.status === 'NEED_REPAIR' || row.status === 'BROKEN').length,
  };
}
