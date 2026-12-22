import type { RequestHandler } from 'express';
import { env } from '../config/env';

/**
 * Header bảo mật cơ bản cho API (tương đương các header chính của Helmet, không thêm dependency).
 * Vite dev server tự phục vụ frontend nên CSP chỉ áp cho phản hồi API/Swagger.
 */
export const securityHeaders: RequestHandler = (req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  // Swagger UI cần inline script/style; API JSON thuần thì chặn toàn bộ nguồn ngoài.
  const isDocs = req.path.startsWith('/api-docs');
  res.setHeader(
    'Content-Security-Policy',
    isDocs
      ? "default-src 'self'; img-src 'self' data: https://validator.swagger.io; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'"
      : "default-src 'none'; frame-ancestors 'none'",
  );
  if (env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  }
  next();
};
