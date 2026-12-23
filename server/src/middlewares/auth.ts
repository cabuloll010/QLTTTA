import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { prisma } from '../config/prisma';
import { AppError } from '../utils/apiResponse';
import { asyncHandler } from './errorHandler';

/** Ngữ cảnh xác thực gắn vào req.auth sau khi verify access token và nạp quyền thật từ DB. */
export interface AuthContext {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  branchId: string | null;
  roles: string[];
  permissions: Set<string>;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

interface AccessTokenPayload {
  sub: string;
  typ: 'access';
}

export function verifyAccessToken(token: string): string | null {
  try {
    const payload = jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: ['HS256'] }) as AccessTokenPayload;
    return payload.typ === 'access' && typeof payload.sub === 'string' ? payload.sub : null;
  } catch {
    return null;
  }
}

export function signAccessToken(userId: string): string {
  return jwt.sign({ sub: userId, typ: 'access' }, env.JWT_ACCESS_SECRET, {
    algorithm: 'HS256',
    expiresIn: env.JWT_ACCESS_EXPIRES_IN as jwt.SignOptions['expiresIn'],
  });
}

/**
 * Nạp quyền từ DB mỗi request (không nhúng quyền vào JWT) để thu hồi/đổi quyền có hiệu lực ngay.
 * Trả về null nếu user không tồn tại hoặc không ở trạng thái ACTIVE.
 */
export async function loadAuthContext(userId: string): Promise<AuthContext | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      fullName: true,
      phone: true,
      status: true,
      branchId: true,
      userRoles: {
        select: {
          role: {
            select: {
              code: true,
              rolePermissions: { select: { permission: { select: { code: true } } } },
            },
          },
        },
      },
    },
  });
  if (!user || user.status !== 'ACTIVE') return null;

  const roles = user.userRoles.map((ur) => ur.role.code);
  const permissions = new Set<string>();
  for (const ur of user.userRoles) {
    for (const rp of ur.role.rolePermissions) permissions.add(rp.permission.code);
  }
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    phone: user.phone,
    branchId: user.branchId,
    roles,
    permissions,
  };
}

/** Xác thực Bearer access token (HS256, 15 phút). Gắn req.auth khi hợp lệ. */
export const authenticate = asyncHandler(async (req, _res, next) => {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    throw new AppError(401, 'UNAUTHORIZED', 'Thiếu token xác thực');
  }
  const token = header.slice('Bearer '.length).trim();

  let payload: AccessTokenPayload;
  try {
    payload = jwt.verify(token, env.JWT_ACCESS_SECRET, {
      algorithms: ['HS256'],
    }) as AccessTokenPayload;
  } catch {
    throw new AppError(401, 'UNAUTHORIZED', 'Token không hợp lệ hoặc đã hết hạn');
  }
  if (payload.typ !== 'access' || typeof payload.sub !== 'string') {
    throw new AppError(401, 'UNAUTHORIZED', 'Token không hợp lệ hoặc đã hết hạn');
  }

  const ctx = await loadAuthContext(payload.sub);
  if (!ctx) {
    throw new AppError(401, 'UNAUTHORIZED', 'Tài khoản không còn hoạt động');
  }
  req.auth = ctx;
  next();
});
