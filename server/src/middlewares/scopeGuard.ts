import type { Request, RequestHandler } from 'express';
import { writeAudit, metaFromRequest } from '../modules/audit/audit.service';
import { AppError } from '../utils/apiResponse';
import { asyncHandler } from './errorHandler';
import type { AuthContext } from './auth';

/** Thuộc tính sở hữu/chi nhánh của tài nguyên đang truy cập. */
export interface ScopeTarget {
  ownerId?: string | null;
  branchId?: string | null;
}

/**
 * OWNER  : chỉ chủ sở hữu tài nguyên (mặc định, fail-closed). Dùng cho tài nguyên cá nhân
 *          như hồ sơ học viên, bài nộp, hóa đơn của học viên.
 * BRANCH : chủ sở hữu HOẶC người cùng chi nhánh. Chỉ khai báo cho route nhân sự nội bộ.
 * Quyền toàn chuỗi: người có `system.manage` (SUPER_ADMIN) truy cập mọi chi nhánh.
 */
export type ScopeMode = 'OWNER' | 'BRANCH';

export function canAccess(ctx: AuthContext, target: ScopeTarget, mode: ScopeMode = 'OWNER'): boolean {
  if (ctx.permissions.has('system.manage')) return true;
  if (target.ownerId && target.ownerId === ctx.id) return true;
  if (mode === 'BRANCH' && target.branchId && ctx.branchId === target.branchId) return true;
  return false;
}

/**
 * Chống IDOR ở tầng backend. Phải đứng sau `authenticate` và `requirePermission`.
 * - resolve trả về null  → 404 (tài nguyên không tồn tại)
 * - không đủ phạm vi     → 403 + AuditLog AUTHZ_DENIED
 */
export function scopeGuard(
  resolve: (req: Request) => Promise<ScopeTarget | null>,
  options: { entity: string; mode?: ScopeMode },
): RequestHandler {
  const mode = options.mode ?? 'OWNER';
  return asyncHandler(async (req, _res, next) => {
    const ctx = req.auth;
    if (!ctx) {
      throw new AppError(401, 'UNAUTHORIZED', 'Thiếu token xác thực');
    }
    const target = await resolve(req);
    if (!target) {
      throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy tài nguyên');
    }
    if (!canAccess(ctx, target, mode)) {
      await writeAudit({
        actorId: ctx.id,
        action: 'AUTHZ_DENIED',
        entity: options.entity,
        entityId: typeof req.params.id === 'string' ? req.params.id : null,
        after: { reason: 'OUT_OF_SCOPE', scopeMode: mode, method: req.method, path: req.originalUrl },
        meta: metaFromRequest(req),
      });
      throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền truy cập tài nguyên này');
    }
    next();
  });
}
