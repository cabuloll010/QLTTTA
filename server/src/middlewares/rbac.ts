import type { RequestHandler } from 'express';
import { writeAudit, metaFromRequest } from '../modules/audit/audit.service';
import { AppError } from '../utils/apiResponse';
import { asyncHandler } from './errorHandler';

/**
 * Kiểm tra quyền động theo mã `module.action` (lấy từ ma trận RBAC trong DB).
 * Phải đặt sau `authenticate`. Không bao giờ so sánh theo tên role.
 * Lần từ chối được ghi AuditLog (AUTHZ_DENIED).
 */
export function requirePermission(permissionCode: string): RequestHandler {
  return asyncHandler(async (req, _res, next) => {
    const ctx = req.auth;
    if (!ctx) {
      throw new AppError(401, 'UNAUTHORIZED', 'Thiếu token xác thực');
    }
    if (!ctx.permissions.has(permissionCode)) {
      await writeAudit({
        actorId: ctx.id,
        action: 'AUTHZ_DENIED',
        entity: 'Permission',
        entityId: permissionCode,
        after: { permission: permissionCode, method: req.method, path: req.originalUrl },
        meta: metaFromRequest(req),
      });
      throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền thực hiện thao tác này');
    }
    next();
  });
}

/** Cho phép khi người dùng có ít nhất một trong các mã quyền được khai báo. */
export function requireAnyPermission(permissionCodes: string[]): RequestHandler {
  return asyncHandler(async (req, _res, next) => {
    const ctx = req.auth;
    if (!ctx) {
      throw new AppError(401, 'UNAUTHORIZED', 'Thiếu token xác thực');
    }
    if (!permissionCodes.some((code) => ctx.permissions.has(code))) {
      await writeAudit({
        actorId: ctx.id,
        action: 'AUTHZ_DENIED',
        entity: 'Permission',
        entityId: permissionCodes.join('|'),
        after: { permissions: permissionCodes, method: req.method, path: req.originalUrl },
        meta: metaFromRequest(req),
      });
      throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền thực hiện thao tác này');
    }
    next();
  });
}
