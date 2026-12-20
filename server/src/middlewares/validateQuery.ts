import type { RequestHandler } from 'express';
import type { ZodType } from 'zod';
import { AppError } from '../utils/apiResponse';

declare global {
  namespace Express {
    interface Request {
      validatedQuery?: unknown;
    }
  }
}

/** Validate req.query bằng Zod, lưu kết quả đã ép kiểu vào req.validatedQuery. */
export function validateQuery<T>(schema: ZodType<T>): RequestHandler {
  return (req, _res, next) => {
    const result = schema.safeParse(req.query);
    if (!result.success) {
      next(
        new AppError(
          400,
          'VALIDATION_ERROR',
          'Tham số truy vấn không hợp lệ',
          result.error.issues.map((issue) => ({
            field: issue.path.join('.') || undefined,
            message: issue.message,
          })),
        ),
      );
      return;
    }
    req.validatedQuery = result.data;
    next();
  };
}
