import type { Request } from 'express';
import { prisma } from '../../config/prisma';
import type { AuthContext } from '../../middlewares/auth';
import { AppError } from '../../utils/apiResponse';
import { metaFromRequest, writeAudit } from '../audit/audit.service';
import type { CreateRoleInput, UpdateRoleInput } from './rbac.schema';

/** Quyền "lõi" — ai giữ quyền này là đang ở mức quản trị cao nhất. */
const PRIVILEGED_PERMISSIONS = ['system.manage', 'rbac.manage'] as const;
const SUPER_ADMIN_CODE = 'SUPER_ADMIN';

export interface RoleView {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  permissions: string[];
  userCount: number;
}

interface RoleRow {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  rolePermissions: Array<{ permission: { code: string } }>;
  _count: { userRoles: number };
}

const roleSelect = {
  id: true,
  code: true,
  name: true,
  description: true,
  isSystem: true,
  rolePermissions: { select: { permission: { select: { code: true } } } },
  _count: { select: { userRoles: true } },
} as const;

function toView(row: RoleRow): RoleView {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    description: row.description,
    isSystem: row.isSystem,
    permissions: row.rolePermissions.map((rp) => rp.permission.code).sort(),
    userCount: row._count.userRoles,
  };
}

/** Role có chứa quyền lõi (system.manage / rbac.manage) được coi là đặc quyền. */
function isPrivilegedPermissionSet(codes: Iterable<string>): boolean {
  const set = new Set(codes);
  return PRIVILEGED_PERMISSIONS.some((code) => set.has(code));
}

function isPrivilegedRole(role: { code: string; isSystem: boolean; permissions: string[] }): boolean {
  return role.isSystem || isPrivilegedPermissionSet(role.permissions);
}

/** Chỉ SUPER_ADMIN (vai trò SUPER_ADMIN và có system.manage) được thao tác trên role đặc quyền. */
async function assertCanTouchPrivileged(
  ctx: AuthContext,
  target: { code: string; isSystem: boolean; permissions: string[] },
  req: Request,
  entityId?: string | null,
): Promise<void> {
  if (!isPrivilegedRole(target)) return;
  if (!ctx.permissions.has('system.manage') || !ctx.roles.includes(SUPER_ADMIN_CODE)) {
    await writeAudit({
      actorId: ctx.id,
      action: 'PRIVILEGE_ESCALATION_BLOCKED',
      entity: 'Role',
      entityId: entityId ?? null,
      after: { reason: 'PRIVILEGED_ROLE', roleCode: target.code, isSystem: target.isSystem },
      meta: metaFromRequest(req),
    });
    throw new AppError(
      403,
      'PRIVILEGE_ESCALATION_BLOCKED',
      'Chỉ Quản trị viên toàn hệ thống mới được thao tác vai trò đặc quyền này',
    );
  }
}

/** Không cho cấp quyền mà người thực hiện không có (chống leo thang). */
async function assertGrantsWithinActorPermissions(
  ctx: AuthContext,
  requested: string[],
  req: Request,
): Promise<void> {
  const unknown = requested.filter((code) => !ctx.permissions.has(code));
  if (unknown.length === 0) return;
  await writeAudit({
    actorId: ctx.id,
    action: 'PRIVILEGE_ESCALATION_BLOCKED',
    entity: 'Role',
    after: { reason: 'GRANT_NOT_HELD', attemptedPermissions: unknown },
    meta: metaFromRequest(req),
  });
  throw new AppError(403, 'PRIVILEGE_ESCALATION_BLOCKED', 'Bạn không thể cấp quyền mà chính mình không có', unknown.map((code) => ({ field: 'permissions', message: code })));
}

/** Đảm bảo mọi mã quyền gửi lên đều tồn tại trong bảng Permission (không nhận chuỗi tự do). */
async function assertPermissionCodesExist(codes: string[]): Promise<void> {
  if (codes.length === 0) return;
  const found = await prisma.permission.findMany({ where: { code: { in: codes } }, select: { code: true } });
  const foundSet = new Set(found.map((p) => p.code));
  const missing = codes.filter((code) => !foundSet.has(code));
  if (missing.length > 0) {
    throw new AppError(400, 'UNKNOWN_PERMISSION', 'Có mã quyền không tồn tại', missing.map((code) => ({ field: 'permissions', message: code })));
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function loadRoleOrThrow(id: string): Promise<RoleView> {
  if (!UUID_RE.test(id)) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy vai trò');
  const row = await prisma.role.findUnique({ where: { id }, select: roleSelect });
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy vai trò');
  return toView(row);
}

export async function listPermissions(): Promise<Array<{ code: string; module: string; action: string; description: string | null }>> {
  const rows = await prisma.permission.findMany({ orderBy: [{ module: 'asc' }, { action: 'asc' }] });
  return rows.map((p) => ({ code: p.code, module: p.module, action: p.action, description: p.description }));
}

export async function listRoles(): Promise<RoleView[]> {
  const rows = await prisma.role.findMany({ orderBy: { code: 'asc' }, select: roleSelect });
  return rows.map(toView);
}

export async function getRole(id: string): Promise<RoleView> {
  return loadRoleOrThrow(id);
}

export async function createRole(ctx: AuthContext, input: CreateRoleInput, req: Request): Promise<RoleView> {
  await assertPermissionCodesExist(input.permissions);
  await assertGrantsWithinActorPermissions(ctx, input.permissions, req);
  if (isPrivilegedPermissionSet(input.permissions)) {
    await assertCanTouchPrivileged(ctx, { code: input.code, isSystem: false, permissions: input.permissions }, req);
  }

  const existing = await prisma.role.findUnique({ where: { code: input.code } });
  if (existing) throw new AppError(409, 'ROLE_CODE_EXISTS', 'Mã vai trò đã tồn tại');

  const permissionRows = input.permissions.length
    ? await prisma.permission.findMany({ where: { code: { in: input.permissions } }, select: { id: true } })
    : [];

  const created = await prisma.$transaction(async (tx) => {
    const role = await tx.role.create({
      data: {
        code: input.code,
        name: input.name,
        description: input.description ?? null,
        isSystem: false,
        rolePermissions: { create: permissionRows.map((p) => ({ permissionId: p.id })) },
      },
      select: { id: true },
    });
    return tx.role.findUniqueOrThrow({ where: { id: role.id }, select: roleSelect });
  });

  const view = toView(created);
  await writeAudit({
    actorId: ctx.id,
    action: 'ROLE_CREATED',
    entity: 'Role',
    entityId: view.id,
    after: { code: view.code, name: view.name, permissions: view.permissions },
    meta: metaFromRequest(req),
  });
  return view;
}

export async function updateRole(ctx: AuthContext, id: string, input: UpdateRoleInput, req: Request): Promise<RoleView> {
  const before = await loadRoleOrThrow(id);

  // Không tự sửa role của chính mình (kể cả role không đặc quyền) để tránh tự nâng/hạ quyền.
  if (ctx.roles.includes(before.code)) {
    await writeAudit({
      actorId: ctx.id,
      action: 'PRIVILEGE_ESCALATION_BLOCKED',
      entity: 'Role',
      entityId: id,
      after: { reason: 'SELF_ROLE_EDIT' },
      meta: metaFromRequest(req),
    });
    throw new AppError(403, 'PRIVILEGE_ESCALATION_BLOCKED', 'Bạn không thể tự sửa vai trò đang được gán cho chính mình');
  }

  await assertCanTouchPrivileged(ctx, before, req, id);

  if (input.permissions) {
    await assertPermissionCodesExist(input.permissions);
    const beforeSet = new Set(before.permissions);
    const added = input.permissions.filter((code) => !beforeSet.has(code));
    await assertGrantsWithinActorPermissions(ctx, added, req);
    if (isPrivilegedPermissionSet(input.permissions)) {
      await assertCanTouchPrivileged(ctx, { code: before.code, isSystem: before.isSystem, permissions: input.permissions }, req, id);
    }
  }

  const after = await prisma.$transaction(async (tx) => {
    if (input.permissions) {
      const permissionRows = input.permissions.length
        ? await tx.permission.findMany({ where: { code: { in: input.permissions } }, select: { id: true } })
        : [];
      await tx.rolePermission.deleteMany({ where: { roleId: id } });
      if (permissionRows.length > 0) {
        await tx.rolePermission.createMany({
          data: permissionRows.map((p) => ({ roleId: id, permissionId: p.id })),
        });
      }
    }
    await tx.role.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
      },
    });
    return tx.role.findUniqueOrThrow({ where: { id }, select: roleSelect });
  });

  const view = toView(after);
  await writeAudit({
    actorId: ctx.id,
    action: 'ROLE_UPDATED',
    entity: 'Role',
    entityId: id,
    before: { name: before.name, description: before.description, permissions: before.permissions },
    after: { name: view.name, description: view.description, permissions: view.permissions },
    meta: metaFromRequest(req),
  });
  return view;
}

export async function deleteRole(ctx: AuthContext, id: string, req: Request): Promise<void> {
  const before = await loadRoleOrThrow(id);
  // Kiểm tra đặc quyền trước để trả 403 cho người không đủ thẩm quyền, không lộ trạng thái role.
  await assertCanTouchPrivileged(ctx, before, req, id);
  if (ctx.roles.includes(before.code)) {
    throw new AppError(403, 'PRIVILEGE_ESCALATION_BLOCKED', 'Bạn không thể xóa vai trò đang được gán cho chính mình');
  }
  if (before.isSystem) {
    throw new AppError(409, 'ROLE_IS_SYSTEM', 'Không thể xóa vai trò hệ thống');
  }
  if (before.userCount > 0) {
    throw new AppError(409, 'ROLE_IN_USE', 'Vai trò đang được gán cho người dùng, hãy gỡ trước khi xóa');
  }

  await prisma.role.delete({ where: { id } });
  await writeAudit({
    actorId: ctx.id,
    action: 'ROLE_DELETED',
    entity: 'Role',
    entityId: id,
    before: { code: before.code, name: before.name, permissions: before.permissions },
    meta: metaFromRequest(req),
  });
}

export async function setUserRoles(ctx: AuthContext, userId: string, roleIds: string[], req: Request): Promise<{ userId: string; roles: string[] }> {
  if (userId === ctx.id) {
    await writeAudit({
      actorId: ctx.id,
      action: 'PRIVILEGE_ESCALATION_BLOCKED',
      entity: 'User',
      entityId: userId,
      after: { reason: 'SELF_ROLE_ASSIGN' },
      meta: metaFromRequest(req),
    });
    throw new AppError(403, 'PRIVILEGE_ESCALATION_BLOCKED', 'Bạn không thể tự thay đổi vai trò của chính mình');
  }

  if (!UUID_RE.test(userId)) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy người dùng');
  const target = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, userRoles: { select: { roleId: true, role: { select: { code: true, isSystem: true, rolePermissions: { select: { permission: { select: { code: true } } } } } } } } },
  });
  if (!target) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy người dùng');

  const requestedRoles = await prisma.role.findMany({ where: { id: { in: roleIds } }, select: { id: true, code: true, isSystem: true, rolePermissions: { select: { permission: { select: { code: true } } } } } });
  if (requestedRoles.length !== roleIds.length) {
    throw new AppError(400, 'UNKNOWN_ROLE', 'Có vai trò không tồn tại');
  }

  // Mỗi role được gán (thêm mới) hoặc gỡ (bỏ khỏi user) đều phải là role mà người thực hiện được phép chạm vào.
  const currentIds = new Set(target.userRoles.map((ur) => ur.roleId));
  const touched = [
    ...requestedRoles.filter((r) => !currentIds.has(r.id)),
    ...target.userRoles.filter((ur) => !roleIds.includes(ur.roleId)).map((ur) => ({
      id: ur.roleId,
      code: ur.role.code,
      isSystem: ur.role.isSystem,
      rolePermissions: ur.role.rolePermissions,
    })),
  ];

  for (const role of touched) {
    const view = {
      code: role.code,
      isSystem: role.isSystem,
      permissions: role.rolePermissions.map((rp) => rp.permission.code),
    };
    await assertCanTouchPrivileged(ctx, view, req, userId);
    // Khi gán role mới: không được cấp role có quyền mà mình không có.
    // Khi gỡ role khỏi user: được phép (thu hẹp quyền), vẫn phải qua kiểm tra đặc quyền ở trên.
    if (!currentIds.has(role.id)) {
      await assertGrantsWithinActorPermissions(ctx, view.permissions, req);
    }
  }

  await prisma.$transaction(async (tx) => {
    await tx.userRole.deleteMany({ where: { userId } });
    if (roleIds.length > 0) {
      await tx.userRole.createMany({ data: roleIds.map((roleId) => ({ userId, roleId })) });
    }
  });

  const finalRoles = await prisma.userRole.findMany({ where: { userId }, select: { role: { select: { code: true } } } });
  const roles = finalRoles.map((ur) => ur.role.code).sort();

  await writeAudit({
    actorId: ctx.id,
    action: 'USER_ROLES_CHANGED',
    entity: 'User',
    entityId: userId,
    before: { roles: target.userRoles.map((ur) => ur.role.code).sort() },
    after: { roles },
    meta: metaFromRequest(req),
  });
  return { userId, roles };
}
