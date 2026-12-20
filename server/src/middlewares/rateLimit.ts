import type { RequestHandler } from 'express';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { getRedis } from '../config/redis';
import { AppError } from '../utils/apiResponse';
import { asyncHandler } from './errorHandler';

/**
 * Rate limit theo IP bằng Redis (bộ đếm cố định).
 * Nếu Redis lỗi thì fail-open (không chặn người dùng hợp lệ vì hạ tầng phụ).
 */
export function rateLimit(options: {
  keyPrefix: string;
  windowSeconds: number;
  max: number;
}): RequestHandler {
  return asyncHandler(async (req, res, next) => {
    const ip = req.ip ?? 'unknown';
    const key = `rl:${env.NODE_ENV}:${options.keyPrefix}:${ip}`;
    let count = 0;
    try {
      const redis = getRedis();
      count = await redis.incr(key);
      if (count === 1) await redis.expire(key, options.windowSeconds);
    } catch (error) {
      logger.warn('Rate limit Redis không khả dụng, bỏ qua', {
        message: error instanceof Error ? error.message : String(error),
      });
      next();
      return;
    }
    if (count > options.max) {
      res.setHeader('Retry-After', String(options.windowSeconds));
      throw new AppError(429, 'RATE_LIMITED', 'Bạn thao tác quá nhanh. Vui lòng thử lại sau ít phút');
    }
    next();
  });
}
