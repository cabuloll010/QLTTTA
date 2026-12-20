import jwt from 'jsonwebtoken';
import { generateSecret, generateSync, generateURI, verifySync } from 'otplib';
import bcrypt from 'bcrypt';
import crypto from 'node:crypto';
import { env } from '../../config/env';
import { getRedis } from '../../config/redis';
import { logger } from '../../config/logger';

export const TOTP_ISSUER = 'Meridian English';
const TOTP_PERIOD = 30;
/** Cho phép lệch 1 bước (30 giây) để bù lệch đồng hồ điện thoại. */
const TOTP_TOLERANCE_SECONDS = TOTP_PERIOD;
const TOTP_REPLAY_TTL_SECONDS = 90;
const BACKUP_CODE_COUNT = 8;
const BACKUP_CODE_BYTES = 5;
const BACKUP_CODE_BCRYPT_COST = 10;
const CHALLENGE_TTL_SECONDS = 5 * 60;
const CHALLENGE_MAX_ATTEMPTS = 5;

export interface ChallengePayload {
  sub: string;
  typ: '2fa_challenge';
  jti: string;
}

/** Tạo secret TOTP mới (Base32) và otpauth URI để client dựng QR. */
export function createTotpEnrollment(email: string): { secret: string; otpauthUri: string } {
  const secret = generateSecret();
  const otpauthUri = generateURI({
    issuer: TOTP_ISSUER,
    label: email,
    secret,
    period: TOTP_PERIOD,
    digits: 6,
  });
  return { secret, otpauthUri };
}

export function generateTotpCode(secret: string, epochSeconds?: number): string {
  return generateSync({ secret, epoch: epochSeconds, period: TOTP_PERIOD, digits: 6 });
}

export interface TotpCheckResult {
  valid: boolean;
  timeStep?: number;
}

/**
 * Xác minh mã TOTP và chặn phát lại cùng một mã (mỗi timeStep chỉ dùng một lần)
 * bằng Redis SET NX EX. Nếu Redis lỗi thì fallback fail-closed cho phát lại:
 * vẫn xác minh mã nhưng không cho bỏ qua bước kiểm tra.
 */
export async function verifyTotpCode(
  secret: string,
  token: string,
  purpose: 'LOGIN' | 'ENROLL' | 'DISABLE',
): Promise<TotpCheckResult> {
  const normalized = token.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(normalized)) return { valid: false };

  const result = verifySync({
    secret,
    token: normalized,
    epochTolerance: TOTP_TOLERANCE_SECONDS,
    period: TOTP_PERIOD,
    digits: 6,
  }) as { valid: boolean; timeStep?: number };
  if (!result.valid) return { valid: false };

  const timeStep = typeof result.timeStep === 'number' ? result.timeStep : Math.floor(Date.now() / 1000 / TOTP_PERIOD);
  // Một timeStep/mã chỉ dùng một lần trong cùng mục đích xác thực.
  const key = `2fa:used:${purpose}:${timeStep}:${crypto.createHash('sha256').update(secret).digest('hex').slice(0, 16)}`;
  try {
    const redis = getRedis();
    const stored = await redis.set(key, '1', 'EX', TOTP_REPLAY_TTL_SECONDS, 'NX');
    if (stored !== 'OK') return { valid: false };
  } catch (error) {
    // Không thể kiểm tra phát lại (Redis down) → fail-closed, không chấp nhận mã.
    logger.warn('Không kiểm tra được chống phát lại TOTP qua Redis', {
      message: error instanceof Error ? error.message : String(error),
    });
    return { valid: false };
  }
  return { valid: true, timeStep };
}

/** Sinh bộ mã dự phòng dạng XXXX-XXXX, trả plaintext một lần và hash bcrypt để lưu DB. */
export async function generateBackupCodes(): Promise<{ plain: string[]; hashes: string[] }> {
  const plain: string[] = [];
  for (let i = 0; i < BACKUP_CODE_COUNT; i += 1) {
    const raw = crypto.randomBytes(BACKUP_CODE_BYTES).toString('hex').toUpperCase();
    plain.push(`${raw.slice(0, 5)}-${raw.slice(5, 10)}`);
  }
  const hashes = await Promise.all(plain.map((code) => bcrypt.hash(normalizeBackupCode(code), BACKUP_CODE_BCRYPT_COST)));
  return { plain, hashes };
}

export function normalizeBackupCode(input: string): string {
  return input.trim().toUpperCase().replace(/[\s-]+/g, '');
}

/** Tìm và so khớp mã dự phòng; trả index trong mảng hash nếu hợp lệ. */
export async function matchBackupCode(input: string, hashes: string[]): Promise<number> {
  const normalized = normalizeBackupCode(input);
  if (!/^[0-9A-F]{10}$/.test(normalized)) return -1;
  for (let i = 0; i < hashes.length; i += 1) {
    const ok = await bcrypt.compare(normalized, hashes[i]);
    if (ok) return i;
  }
  return -1;
}

export function signTwoFactorChallenge(userId: string): string {
  return jwt.sign(
    { sub: userId, typ: '2fa_challenge', jti: crypto.randomUUID() } satisfies ChallengePayload,
    env.JWT_ACCESS_SECRET,
    { algorithm: 'HS256', expiresIn: CHALLENGE_TTL_SECONDS },
  );
}

export function verifyTwoFactorChallenge(token: string): ChallengePayload | null {
  try {
    const payload = jwt.verify(token, env.JWT_ACCESS_SECRET, {
      algorithms: ['HS256'],
    }) as Partial<ChallengePayload>;
    if (payload.typ !== '2fa_challenge' || typeof payload.sub !== 'string' || typeof payload.jti !== 'string') {
      return null;
    }
    return { sub: payload.sub, typ: '2fa_challenge', jti: payload.jti };
  } catch {
    return null;
  }
}

export function challengeAttemptsKey(jti: string): string {
  return `2fa:challenge:${jti}`;
}

export async function consumeChallengeAttempt(jti: string): Promise<number> {
  const key = challengeAttemptsKey(jti);
  try {
    const redis = getRedis();
    const count = await redis.incr(key);
    if (count === 1) await redis.expire(key, CHALLENGE_TTL_SECONDS);
    return count;
  } catch {
    // Không thể đếm số lần thử thì fail-closed, tránh vô hiệu hóa giới hạn chống brute force.
    return CHALLENGE_MAX_ATTEMPTS + 1;
  }
}

export async function clearChallengeAttempts(jti: string): Promise<void> {
  try {
    await getRedis().del(challengeAttemptsKey(jti));
  } catch {
    // ignore
  }
}

export const TWO_FACTOR_LIMITS = {
  CHALLENGE_TTL_SECONDS,
  CHALLENGE_MAX_ATTEMPTS,
};
