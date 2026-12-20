import crypto from 'node:crypto';

/** Refresh token ngẫu nhiên 256-bit, trả cho client dưới dạng base64url. */
export function generateRefreshToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

/** Chỉ lưu SHA-256 hash của refresh token trong DB, không bao giờ lưu bản gốc. */
export function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}
