import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { AppError, type ErrorDetail } from '../utils/apiResponse';
import { env } from '../config/env';
import { logger } from '../config/logger';

export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({
    success: false,
    error: {
      code: 'NOT_FOUND',
      message: `Không tìm thấy đường dẫn ${req.method} ${req.originalUrl}`,
      details: [],
    },
  });
}

interface ErrorWithMeta {
  status?: number;
  code?: string | number;
  name?: string;
  message?: string;
  details?: ErrorDetail[];
  issues?: ErrorDetail[];
  stack?: string;
}

export function errorHandler(
  error: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (error instanceof AppError) {
    res.status(error.statusCode).json({
      success: false,
      error: {
        code: error.code,
        message: error.message,
        details: error.details,
      },
    });
    return;
  }

  const uploadErr = error as { name?: string; code?: string } | null;
  if (uploadErr && uploadErr.name === 'MulterError') {
    if (uploadErr.code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({
        success: false,
        error: {
          code: 'FILE_TOO_LARGE',
          message: 'Tệp vượt quá dung lượng tối đa 10MB',
          details: [],
        },
      });
      return;
    }
    res.status(400).json({
      success: false,
      error: {
        code: 'UPLOAD_ERROR',
        message: 'Yêu cầu tải tệp lên không hợp lệ',
        details: [],
      },
    });
    return;
  }

  const err = (error ?? {}) as ErrorWithMeta;
  const isProd = env.NODE_ENV === 'production';
  const status = typeof err.status === 'number' ? err.status : 500;
  const message =
    status >= 500 && isProd
      ? 'Hệ thống gặp sự cố tạm thời. Vui lòng thử lại sau.'
      : (err.message ?? 'Lỗi không xác định');

  logger.error('Unhandled request error', {
    status,
    name: err.name,
    message: err.message,
    ...(isProd ? {} : { stack: err.stack }),
  });

  res.status(status).json({
    success: false,
    error: {
      code: status >= 500 ? 'INTERNAL_SERVER_ERROR' : 'REQUEST_ERROR',
      message,
      details: err.details ?? err.issues ?? [],
      ...(isProd ? {} : { stack: err.stack }),
    },
  });
}

export function asyncHandler(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}
