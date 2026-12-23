import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import type { Request, Response } from 'express';
import { env } from '../../config/env';
import { prisma } from '../../config/prisma';
import { signAccessToken, loadAuthContext, type AuthContext } from '../../middlewares/auth';
import { AppError } from '../../utils/apiResponse';
import { writeAudit, metaFromRequest } from '../audit/audit.service';
import { generateRefreshToken, hashToken } from './token';
import {
  clearChallengeAttempts,
  consumeChallengeAttempt,
  createTotpEnrollment,
  generateBackupCodes,
  matchBackupCode,
  signTwoFactorChallenge,
  TWO_FACTOR_LIMITS,
  verifyTotpCode,
  verifyTwoFactorChallenge,
} from './totp';

export const REFRESH_COOKIE_NAME = 'meridian_refresh_token';
export const REFRESH_COOKIE_PATH = '/api/auth';
const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MINUTES = 15;

/** Hash giả để so sánh khi email không tồn tại, giảm lệch thời gian phản hồi. */
let dummyHash: string | null = null;
function getDummyHash(): string {
  if (!dummyHash) dummyHash = bcrypt.hashSync('meridian-dummy-password', 10);
  return dummyHash;
}

export function setRefreshCookie(res: Response, token: string): void {
  res.cookie(REFRESH_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.NODE_ENV === 'production',
    path: REFRESH_COOKIE_PATH,
    maxAge: env.JWT_REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000,
  });
}

export function clearRefreshCookie(res: Response): void {
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.NODE_ENV === 'production',
    path: REFRESH_COOKIE_PATH,
  });
}

export function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  const result: Record<string, string> = {};
  if (!header) return result;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const name = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (name) {
      try {
        result[name] = decodeURIComponent(value);
      } catch {
        result[name] = value;
      }
    }
  }
  return result;
}

function getRefreshTokenFromRequest(req: Request): string | null {
  const token = parseCookies(req)[REFRESH_COOKIE_NAME];
  return token && token.length > 0 ? token : null;
}

export interface PublicUser {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  branchId: string | null;
  roles: string[];
  permissions: string[];
}

function toPublicUser(ctx: AuthContext): PublicUser {
  return {
    id: ctx.id,
    email: ctx.email,
    fullName: ctx.fullName,
    phone: ctx.phone,
    branchId: ctx.branchId,
    roles: ctx.roles,
    permissions: Array.from(ctx.permissions).sort(),
  };
}

export interface AuthResult {
  accessToken: string;
  refreshToken: string;
  user: PublicUser;
}

export interface LoginResult {
  requiresTwoFactor: true;
  challengeToken: string;
}

export type LoginResponse = AuthResult | LoginResult;

async function issueRefreshToken(input: {
  userId: string;
  tokenFamily: string;
  ipAddress: string | null;
  userAgent: string | null;
}): Promise<string> {
  const raw = generateRefreshToken();
  await prisma.refreshToken.create({
    data: {
      userId: input.userId,
      tokenHash: hashToken(raw),
      tokenFamily: input.tokenFamily,
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
      expiresAt: new Date(Date.now() + env.JWT_REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000),
    },
  });
  return raw;
}

export async function login(input: {
  email: string;
  password: string;
  req: Request;
}): Promise<LoginResponse> {
  const { email, password, req } = input;
  const meta = metaFromRequest(req);

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    await bcrypt.compare(password, getDummyHash());
    await writeAudit({
      actorId: null,
      action: 'LOGIN_FAILED',
      entity: 'User',
      after: { email, reason: 'INVALID_CREDENTIALS' },
      meta,
    });
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Email hoặc mật khẩu không đúng');
  }

  if (user.status === 'INACTIVE') {
    await writeAudit({
      actorId: user.id,
      action: 'LOGIN_FAILED',
      entity: 'User',
      entityId: user.id,
      after: { email, reason: 'ACCOUNT_INACTIVE' },
      meta,
    });
    throw new AppError(403, 'ACCOUNT_INACTIVE', 'Tài khoản đã bị vô hiệu hóa');
  }

  const now = new Date();
  if (user.status === 'LOCKED') {
    await writeAudit({
      actorId: user.id,
      action: 'LOGIN_FAILED',
      entity: 'User',
      entityId: user.id,
      after: { email, reason: 'ACCOUNT_LOCKED' },
      meta,
    });
    throw new AppError(423, 'ACCOUNT_LOCKED', 'Tài khoản đang bị khóa. Vui lòng liên hệ quản trị viên');
  }

  // Nếu khóa tạm đã hết hạn thì mở khóa và đếm lại từ đầu.
  if (user.lockedUntil && user.lockedUntil <= now) {
    await prisma.user.update({
      where: { id: user.id },
      data: { failedLoginAttempts: 0, lockedUntil: null },
    });
    user.failedLoginAttempts = 0;
    user.lockedUntil = null;
  }

  if (user.lockedUntil && user.lockedUntil > now) {
    await writeAudit({
      actorId: user.id,
      action: 'LOGIN_FAILED',
      entity: 'User',
      entityId: user.id,
      after: { email, reason: 'ACCOUNT_TEMP_LOCKED', lockedUntil: user.lockedUntil.toISOString() },
      meta,
    });
    throw new AppError(
      423,
      'ACCOUNT_LOCKED',
      'Tài khoản tạm khóa do đăng nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút',
    );
  }

  const passwordOk = await bcrypt.compare(password, user.passwordHash);
  if (!passwordOk) {
    const attempts = user.failedLoginAttempts + 1;
    const shouldLock = attempts >= MAX_FAILED_ATTEMPTS;
    const lockedUntil = shouldLock ? new Date(now.getTime() + LOCK_MINUTES * 60 * 1000) : null;
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: shouldLock ? 0 : attempts,
        lockedUntil,
      },
    });
    await writeAudit({
      actorId: user.id,
      action: shouldLock ? 'ACCOUNT_LOCKED' : 'LOGIN_FAILED',
      entity: 'User',
      entityId: user.id,
      before: { failedLoginAttempts: user.failedLoginAttempts },
      after: {
        email,
        reason: 'INVALID_CREDENTIALS',
        failedLoginAttempts: attempts,
        ...(lockedUntil ? { lockedUntil: lockedUntil.toISOString() } : {}),
      },
      meta,
    });
    if (shouldLock) {
      throw new AppError(
        423,
        'ACCOUNT_LOCKED',
        'Tài khoản tạm khóa do đăng nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút',
      );
    }
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Email hoặc mật khẩu không đúng');
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { failedLoginAttempts: 0, lockedUntil: null },
  });

  // Tài khoản bật 2FA: chưa cấp phiên, chỉ trả challenge ngắn hạn để hoàn tất ở /2fa/verify-login.
  if (user.twoFactorEnabled) {
    await writeAudit({
      actorId: user.id,
      action: '2FA_CHALLENGE_ISSUED',
      entity: 'User',
      entityId: user.id,
      after: { email: user.email },
      meta,
    });
    return { requiresTwoFactor: true, challengeToken: signTwoFactorChallenge(user.id) };
  }

  return completeLogin(user.id, user.email, meta, now);
}

/** Cấp phiên đăng nhập (access + refresh) sau khi đã xác thực đủ yếu tố. */
async function completeLogin(
  userId: string,
  email: string,
  meta: ReturnType<typeof metaFromRequest>,
  now: Date,
): Promise<AuthResult> {
  const tokenFamily = crypto.randomUUID();
  const refreshToken = await issueRefreshToken({
    userId,
    tokenFamily,
    ipAddress: meta.ipAddress ?? null,
    userAgent: meta.userAgent ?? null,
  });

  await prisma.user.update({
    where: { id: userId },
    data: { lastLoginAt: now },
  });

  const ctx = await loadAuthContext(userId);
  if (!ctx) {
    throw new AppError(403, 'ACCOUNT_INACTIVE', 'Tài khoản đã bị vô hiệu hóa');
  }
  const accessToken = signAccessToken(userId);

  await writeAudit({
    actorId: userId,
    action: 'LOGIN_SUCCESS',
    entity: 'User',
    entityId: userId,
    after: { email, tokenFamily },
    meta,
  });

  return { accessToken, refreshToken, user: toPublicUser(ctx) };
}

/** Hoàn tất đăng nhập 2FA bằng mã TOTP hoặc backup code (dùng một lần). */
export async function verifyLoginTwoFactor(input: {
  challengeToken: string;
  code: string;
  req: Request;
}): Promise<AuthResult> {
  const meta = metaFromRequest(input.req);
  const payload = verifyTwoFactorChallenge(input.challengeToken);
  if (!payload) {
    throw new AppError(401, 'TWO_FACTOR_CHALLENGE_INVALID', 'Phiên xác thực 2FA không hợp lệ hoặc đã hết hạn');
  }

  const attempts = await consumeChallengeAttempt(payload.jti);
  if (attempts > TWO_FACTOR_LIMITS.CHALLENGE_MAX_ATTEMPTS) {
    throw new AppError(429, 'TWO_FACTOR_LOCKED', 'Nhập sai mã quá nhiều lần. Vui lòng đăng nhập lại');
  }

  const user = await prisma.user.findUnique({ where: { id: payload.sub } });
  if (!user || user.status !== 'ACTIVE' || !user.twoFactorEnabled || !user.twoFactorSecret) {
    throw new AppError(401, 'TWO_FACTOR_CHALLENGE_INVALID', 'Phiên xác thực 2FA không hợp lệ hoặc đã hết hạn');
  }

  const totp = await verifyTotpCode(user.twoFactorSecret, input.code, 'LOGIN');
  if (totp.valid) {
    await clearChallengeAttempts(payload.jti);
    return completeLogin(user.id, user.email, meta, new Date());
  }

  // Thử backup code (dùng một lần): xóa hash đã dùng trong cùng thao tác cập nhật có điều kiện.
  const backupIndex = await matchBackupCode(input.code, user.backupCodeHashes);
  if (backupIndex >= 0) {
    const remaining = user.backupCodeHashes.filter((_, i) => i !== backupIndex);
    const consumed = await prisma.user.updateMany({
      where: { id: user.id, backupCodeHashes: { equals: user.backupCodeHashes } },
      data: { backupCodeHashes: remaining },
    });
    if (consumed.count === 1) {
      await clearChallengeAttempts(payload.jti);
      await writeAudit({
        actorId: user.id,
        action: 'BACKUP_CODE_USED',
        entity: 'User',
        entityId: user.id,
        after: { remainingBackupCodes: remaining.length },
        meta,
      });
      return completeLogin(user.id, user.email, meta, new Date());
    }
  }

  await writeAudit({
    actorId: user.id,
    action: '2FA_VERIFY_FAILED',
    entity: 'User',
    entityId: user.id,
    after: { context: 'LOGIN', attempt: attempts },
    meta,
  });
  throw new AppError(401, 'TWO_FACTOR_CODE_INVALID', 'Mã xác thực không đúng');
}

export interface TwoFactorSetupResult {
  secret: string;
  otpauthUri: string;
}

/** Bước 1 của enroll: tạo secret tạm lưu DB (chưa bật 2FA) và trả URI để dựng QR. */
export async function startTwoFactorSetup(req: Request): Promise<TwoFactorSetupResult> {
  const ctx = req.auth;
  if (!ctx) throw new AppError(401, 'UNAUTHORIZED', 'Thiếu token xác thực');
  const user = await prisma.user.findUniqueOrThrow({ where: { id: ctx.id } });
  if (user.twoFactorEnabled) {
    throw new AppError(409, 'TWO_FACTOR_ALREADY_ENABLED', 'Tài khoản đã bật xác thực hai lớp');
  }
  const enrollment = createTotpEnrollment(user.email);
  await prisma.user.update({
    where: { id: user.id },
    data: { twoFactorSecret: enrollment.secret, backupCodeHashes: [] },
  });
  await writeAudit({
    actorId: user.id,
    action: '2FA_SETUP_STARTED',
    entity: 'User',
    entityId: user.id,
    meta: metaFromRequest(req),
  });
  return enrollment;
}

/** Bước 2 của enroll: xác minh mã đầu tiên, bật 2FA và trả backup codes một lần. */
export async function enableTwoFactor(req: Request, code: string): Promise<{ backupCodes: string[] }> {
  const ctx = req.auth;
  if (!ctx) throw new AppError(401, 'UNAUTHORIZED', 'Thiếu token xác thực');
  const user = await prisma.user.findUniqueOrThrow({ where: { id: ctx.id } });
  if (user.twoFactorEnabled) {
    throw new AppError(409, 'TWO_FACTOR_ALREADY_ENABLED', 'Tài khoản đã bật xác thực hai lớp');
  }
  if (!user.twoFactorSecret) {
    throw new AppError(409, 'TWO_FACTOR_SETUP_REQUIRED', 'Vui lòng khởi tạo 2FA trước khi xác nhận');
  }
  const totp = await verifyTotpCode(user.twoFactorSecret, code, 'ENROLL');
  if (!totp.valid) {
    await writeAudit({
      actorId: user.id,
      action: '2FA_VERIFY_FAILED',
      entity: 'User',
      entityId: user.id,
      after: { context: 'ENROLL' },
      meta: metaFromRequest(req),
    });
    throw new AppError(400, 'TWO_FACTOR_CODE_INVALID', 'Mã xác thực không đúng');
  }
  const { plain, hashes } = await generateBackupCodes();
  // Cập nhật có điều kiện để tránh bật 2FA hai lần do request đồng thời.
  const updated = await prisma.user.updateMany({
    where: { id: user.id, twoFactorEnabled: false, twoFactorSecret: user.twoFactorSecret },
    data: { twoFactorEnabled: true, backupCodeHashes: hashes },
  });
  if (updated.count === 0) {
    throw new AppError(409, 'TWO_FACTOR_ALREADY_ENABLED', 'Tài khoản đã bật xác thực hai lớp');
  }
  await writeAudit({
    actorId: user.id,
    action: '2FA_ENABLED',
    entity: 'User',
    entityId: user.id,
    after: { twoFactorEnabled: true, backupCodeCount: hashes.length },
    meta: metaFromRequest(req),
  });
  return { backupCodes: plain };
}

/** Tắt 2FA: yêu cầu mật khẩu + mã TOTP (hoặc backup code). Thu hồi mọi phiên để buộc đăng nhập lại. */
export async function disableTwoFactor(
  req: Request,
  input: { password: string; code: string },
): Promise<void> {
  const ctx = req.auth;
  if (!ctx) throw new AppError(401, 'UNAUTHORIZED', 'Thiếu token xác thực');
  const user = await prisma.user.findUniqueOrThrow({ where: { id: ctx.id } });
  if (!user.twoFactorEnabled || !user.twoFactorSecret) {
    throw new AppError(409, 'TWO_FACTOR_NOT_ENABLED', 'Tài khoản chưa bật xác thực hai lớp');
  }
  const meta = metaFromRequest(req);

  const passwordOk = await bcrypt.compare(input.password, user.passwordHash);
  if (!passwordOk) {
    await writeAudit({
      actorId: user.id,
      action: '2FA_VERIFY_FAILED',
      entity: 'User',
      entityId: user.id,
      after: { context: 'DISABLE', reason: 'INVALID_PASSWORD' },
      meta,
    });
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Mật khẩu không đúng');
  }

  const totp = await verifyTotpCode(user.twoFactorSecret, input.code, 'DISABLE');
  let usedBackup = false;
  if (!totp.valid) {
    const backupIndex = await matchBackupCode(input.code, user.backupCodeHashes);
    if (backupIndex < 0) {
      await writeAudit({
        actorId: user.id,
        action: '2FA_VERIFY_FAILED',
        entity: 'User',
        entityId: user.id,
        after: { context: 'DISABLE' },
        meta,
      });
      throw new AppError(400, 'TWO_FACTOR_CODE_INVALID', 'Mã xác thực không đúng');
    }
    usedBackup = true;
  }

  await prisma.$transaction(async (tx) => {
    const updated = await tx.user.updateMany({
      where: { id: user.id, twoFactorEnabled: true },
      data: { twoFactorEnabled: false, twoFactorSecret: null, backupCodeHashes: [] },
    });
    if (updated.count === 0) {
      throw new AppError(409, 'TWO_FACTOR_NOT_ENABLED', 'Tài khoản chưa bật xác thực hai lớp');
    }
    await tx.refreshToken.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  });

  await writeAudit({
    actorId: user.id,
    action: '2FA_DISABLED',
    entity: 'User',
    entityId: user.id,
    before: { twoFactorEnabled: true, backupCodeCount: user.backupCodeHashes.length },
    after: { twoFactorEnabled: false, usedBackupCode: usedBackup, revokedAllSessions: true },
    meta,
  });
}

/** Trả trạng thái 2FA của chính người dùng (không trả secret hay hash). */
export async function getTwoFactorStatus(req: Request): Promise<{ enabled: boolean; backupCodesRemaining: number }> {
  const ctx = req.auth;
  if (!ctx) throw new AppError(401, 'UNAUTHORIZED', 'Thiếu token xác thực');
  const user = await prisma.user.findUniqueOrThrow({ where: { id: ctx.id } });
  return { enabled: user.twoFactorEnabled, backupCodesRemaining: user.backupCodeHashes.length };
}


/** Thu hồi toàn bộ family token (dùng khi phát hiện refresh token bị dùng lại). */
async function revokeFamily(tokenFamily: string): Promise<void> {
  await prisma.refreshToken.updateMany({
    where: { tokenFamily, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function refresh(req: Request): Promise<AuthResult> {
  const raw = getRefreshTokenFromRequest(req);
  if (!raw) {
    throw new AppError(401, 'REFRESH_TOKEN_INVALID', 'Phiên đăng nhập không hợp lệ');
  }
  const tokenHash = hashToken(raw);
  const meta = metaFromRequest(req);

  const stored = await prisma.refreshToken.findUnique({ where: { tokenHash } });
  if (!stored) {
    throw new AppError(401, 'REFRESH_TOKEN_INVALID', 'Phiên đăng nhập không hợp lệ');
  }

  // Token đã bị thu hồi mà vẫn được dùng lại → nghi vấn đánh cắp: thu hồi cả family.
  if (stored.revokedAt) {
    await revokeFamily(stored.tokenFamily);
    await writeAudit({
      actorId: stored.userId,
      action: 'REFRESH_TOKEN_REUSE',
      entity: 'RefreshToken',
      entityId: stored.id,
      after: { tokenFamily: stored.tokenFamily },
      meta,
    });
    throw new AppError(401, 'REFRESH_TOKEN_REUSED', 'Phiên đăng nhập đã bị thu hồi. Vui lòng đăng nhập lại');
  }

  if (stored.expiresAt <= new Date()) {
    await prisma.refreshToken.update({ where: { id: stored.id }, data: { revokedAt: new Date() } });
    throw new AppError(401, 'REFRESH_TOKEN_INVALID', 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại');
  }

  const ctx = await loadAuthContext(stored.userId);
  if (!ctx) {
    await revokeFamily(stored.tokenFamily);
    throw new AppError(401, 'UNAUTHORIZED', 'Tài khoản không còn hoạt động');
  }

  const newRaw = generateRefreshToken();
  // Transaction + cập nhật có điều kiện (revokedAt: null) chống 2 request refresh đồng thời cùng dùng 1 token.
  // Lỗi DB không bị nuốt: nó được ném lên errorHandler như lỗi 500 bình thường.
  const rotated = await prisma.$transaction(async (tx) => {
    const updated = await tx.refreshToken.updateMany({
      where: { id: stored.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (updated.count === 0) return false;
    await tx.refreshToken.create({
      data: {
        userId: ctx.id,
        tokenHash: hashToken(newRaw),
        tokenFamily: stored.tokenFamily,
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
        expiresAt: new Date(Date.now() + env.JWT_REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000),
      },
    });
    return true;
  });

  if (!rotated) {
    await revokeFamily(stored.tokenFamily);
    await writeAudit({
      actorId: stored.userId,
      action: 'REFRESH_TOKEN_REUSE',
      entity: 'RefreshToken',
      entityId: stored.id,
      after: { tokenFamily: stored.tokenFamily, reason: 'CONCURRENT_ROTATION' },
      meta,
    });
    throw new AppError(401, 'REFRESH_TOKEN_REUSED', 'Phiên đăng nhập đã bị thu hồi. Vui lòng đăng nhập lại');
  }

  return {
    accessToken: signAccessToken(ctx.id),
    refreshToken: newRaw,
    user: toPublicUser(ctx),
  };
}

export async function logout(req: Request, res: Response): Promise<void> {
  const raw = getRefreshTokenFromRequest(req);
  if (raw) {
    const tokenHash = hashToken(raw);
    const stored = await prisma.refreshToken.findUnique({ where: { tokenHash } });
    if (stored && !stored.revokedAt) {
      await prisma.refreshToken.update({
        where: { id: stored.id },
        data: { revokedAt: new Date() },
      });
      await writeAudit({
        actorId: stored.userId,
        action: 'LOGOUT',
        entity: 'RefreshToken',
        entityId: stored.id,
        meta: metaFromRequest(req),
      });
    }
  }
  clearRefreshCookie(res);
}

export async function logoutAll(req: Request, res: Response): Promise<void> {
  const ctx = req.auth;
  if (!ctx) {
    throw new AppError(401, 'UNAUTHORIZED', 'Thiếu token xác thực');
  }
  const result = await prisma.refreshToken.updateMany({
    where: { userId: ctx.id, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  await writeAudit({
    actorId: ctx.id,
    action: 'LOGOUT_ALL',
    entity: 'User',
    entityId: ctx.id,
    after: { revokedSessions: result.count },
    meta: metaFromRequest(req),
  });
  clearRefreshCookie(res);
}

export function getMe(req: Request): PublicUser {
  const ctx = req.auth;
  if (!ctx) {
    throw new AppError(401, 'UNAUTHORIZED', 'Thiếu token xác thực');
  }
  return toPublicUser(ctx);
}

const PASSWORD_BCRYPT_COST = 10;

/**
 * Đổi mật khẩu cho người đang đăng nhập.
 * - Bắt buộc đúng mật khẩu hiện tại (chống dùng access token bị lộ để đổi mật khẩu).
 * - Thu hồi mọi refresh token còn hiệu lực (các thiết bị khác phải đăng nhập lại).
 * - Ghi AuditLog PASSWORD_CHANGED, không ghi mật khẩu hay hash vào log.
 */
export async function changePassword(req: Request, res: Response, input: { currentPassword: string; newPassword: string }): Promise<void> {
  const ctx = req.auth;
  if (!ctx) throw new AppError(401, 'UNAUTHORIZED', 'Thiếu token xác thực');
  const meta = metaFromRequest(req);

  const user = await prisma.user.findUniqueOrThrow({ where: { id: ctx.id }, select: { id: true, passwordHash: true } });
  const currentOk = await bcrypt.compare(input.currentPassword, user.passwordHash);
  if (!currentOk) {
    await writeAudit({
      actorId: user.id,
      action: 'PASSWORD_CHANGE_FAILED',
      entity: 'User',
      entityId: user.id,
      after: { reason: 'INVALID_CURRENT_PASSWORD' },
      meta,
    });
    throw new AppError(400, 'INVALID_CURRENT_PASSWORD', 'Mật khẩu hiện tại không đúng');
  }

  const newHash = await bcrypt.hash(input.newPassword, PASSWORD_BCRYPT_COST);
  const revoked = await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data: { passwordHash: newHash, failedLoginAttempts: 0, lockedUntil: null } });
    const result = await tx.refreshToken.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
    return result.count;
  });

  await writeAudit({
    actorId: user.id,
    action: 'PASSWORD_CHANGED',
    entity: 'User',
    entityId: user.id,
    after: { revokedSessions: revoked },
    meta,
  });
  clearRefreshCookie(res);
}
