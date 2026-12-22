import fs from 'node:fs';
import path from 'node:path';
import type { RequestHandler } from 'express';
import multer from 'multer';
import { AppError } from '../utils/apiResponse';
import { env } from '../config/env';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/** Allowlist MIME thực theo magic bytes (không tin Content-Type/đuôi do client gửi). */
const ALLOWED_MIME_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 20, fieldSize: 64 * 1024 },
});

/** Trường `file` trong multipart/form-data; vượt 10MB hoặc sai định dạng do errorHandler chuẩn hóa. */
export const uploadSingleFile: RequestHandler = upload.single('file');

/** Chấp nhận cả JSON và multipart/form-data (dùng cho nộp bài có hoặc không kèm tệp). */
export const optionalSingleFile: RequestHandler = (req, res, next) => {
  if (req.is('multipart/form-data')) {
    upload.single('file')(req, res, (error) => {
      if (error) {
        next(error);
        return;
      }
      next();
    });
    return;
  }
  next();
};

declare global {
  namespace Express {
    interface Request {
      verifiedUpload?: VerifiedUpload;
    }
  }
}

export interface VerifiedUpload {
  buffer: Buffer;
  size: number;
  ext: string;
  mimeType: string;
  fileName: string;
}

/** Làm sạch tên tệp gốc để lưu hiển thị; KHÔNG bao giờ dùng tên này làm đường dẫn đĩa. */
export function sanitizeOriginalName(originalName: string | undefined): string {
  let name = path.basename(originalName ?? '');
  // busboy mặc định giải mã tên tệp theo latin1; khôi phục UTF-8 nếu hợp lệ để giữ dấu tiếng Việt.
  if (/[\u0080-\u00ff]/.test(name)) {
    const recovered = Buffer.from(name, 'latin1').toString('utf8');
    if (!recovered.includes('\uFFFD')) name = recovered;
  }
  const cleaned = name.replace(/[\u0000-\u001f\u007f"\\/]/g, '').trim();
  return (cleaned || 'tệp-đính-kèm').slice(0, 200);
}

/**
 * Kiểm tra magic bytes thực bằng `file-type` (ESM thuần nên nạp động trong CJS).
 * Chỉ chấp nhận allowlist; trả MIME chuẩn hóa theo định dạng phát hiện được.
 */
export async function verifyUploadedFile(file: Express.Multer.File | undefined): Promise<VerifiedUpload> {
  if (!file || !file.buffer || file.size === 0) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Vui lòng chọn tệp cần tải lên', [
      { field: 'file', message: 'Tệp là bắt buộc' },
    ]);
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new AppError(413, 'FILE_TOO_LARGE', 'Tệp vượt quá dung lượng tối đa 10MB');
  }
  const { fileTypeFromBuffer } = await import('file-type');
  const detected = await fileTypeFromBuffer(file.buffer);
  const mimeType = detected ? ALLOWED_MIME_BY_EXT[detected.ext] : undefined;
  if (!detected || !mimeType) {
    throw new AppError(
      400,
      'INVALID_FILE_TYPE',
      'Tệp không hợp lệ hoặc không đúng định dạng cho phép (PDF, PNG, JPG, WEBP, MP3, WAV, DOCX, XLSX)',
    );
  }
  return {
    buffer: file.buffer,
    size: file.size,
    ext: detected.ext,
    mimeType,
    fileName: sanitizeOriginalName(file.originalname),
  };
}

const AUDIO_MIME_BY_EXT: Record<string, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
};

/** Kiểm tra magic bytes chỉ chấp nhận audio MP3/WAV cho ngân hàng câu hỏi Listening. */
export async function verifyAudioUploadedFile(file: Express.Multer.File | undefined): Promise<VerifiedUpload> {
  if (!file || !file.buffer || file.size === 0) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Vui lòng chọn tệp audio cần tải lên', [
      { field: 'file', message: 'Tệp audio là bắt buộc' },
    ]);
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new AppError(413, 'FILE_TOO_LARGE', 'Tệp vượt quá dung lượng tối đa 10MB');
  }
  const { fileTypeFromBuffer } = await import('file-type');
  const detected = await fileTypeFromBuffer(file.buffer);
  const mimeType = detected ? AUDIO_MIME_BY_EXT[detected.ext] : undefined;
  if (!detected || !mimeType) {
    throw new AppError(400, 'INVALID_FILE_TYPE', 'Tệp audio không hợp lệ (chỉ chấp nhận MP3 hoặc WAV thực)');
  }
  return {
    buffer: file.buffer,
    size: file.size,
    ext: detected.ext,
    mimeType,
    fileName: sanitizeOriginalName(file.originalname),
  };
}

/** Thư mục con hợp lệ: chỉ `materials`, `submissions` hoặc `exam-audio`. */
export type UploadFolder = 'materials' | 'submissions' | 'exam-audio';

/** Lưu tệp với tên UUID (không ghép tên gốc người dùng vào đường dẫn đĩa). */
export async function persistUpload(folder: UploadFolder, file: VerifiedUpload, id: string): Promise<string> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    throw new AppError(500, 'UPLOAD_STORAGE_ERROR', 'Tên tệp lưu trữ không hợp lệ');
  }
  const baseDir = path.resolve(env.uploadDir);
  const targetDir = path.resolve(baseDir, folder);
  if (!targetDir.startsWith(`${baseDir}${path.sep}`)) {
    throw new AppError(500, 'UPLOAD_STORAGE_ERROR', 'Cấu hình lưu trữ tệp không hợp lệ');
  }
  await fs.promises.mkdir(targetDir, { recursive: true, mode: 0o750 });
  const fullPath = path.join(targetDir, `${id}.${file.ext}`);
  await fs.promises.writeFile(fullPath, file.buffer, { flag: 'wx', mode: 0o640 });
  // `storagePath` lưu đường dẫn tương đối dùng dấu `/`, luôn tính lại từ uploadDir khi đọc.
  return `${folder}/${id}.${file.ext}`;
}

/** Phân giải storagePath trong DB thành đường dẫn tuyệt đối, chặn path traversal. */
export function resolveStoredFile(storagePath: string): string {
  const baseDir = path.resolve(env.uploadDir);
  const candidate = path.resolve(baseDir, storagePath);
  if (!candidate.startsWith(`${baseDir}${path.sep}`)) {
    throw new AppError(400, 'INVALID_FILE_PATH', 'Đường dẫn tệp không hợp lệ');
  }
  return candidate;
}

export async function removeStoredFile(storagePath: string | null | undefined): Promise<void> {
  if (!storagePath) return;
  try {
    const fullPath = resolveStoredFile(storagePath);
    await fs.promises.unlink(fullPath);
  } catch {
    // Dọn tệp là best-effort; bản ghi DB vẫn là nguồn chân lý.
  }
}
