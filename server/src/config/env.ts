import path from 'node:path';
import fs from 'node:fs';
import dotenv from 'dotenv';
import { z } from 'zod';

// Local development loads the root .env once. Missing optional sections stay empty.
const rootEnv = path.resolve(__dirname, '..', '..', '..', '.env');
if (fs.existsSync(rootEnv)) {
  dotenv.config({ path: rootEnv, override: false });
}

const optionalString = z
  .string()
  .optional()
  .transform((value) => (value && value.trim().length > 0 ? value.trim() : undefined));

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  PUBLIC_APP_URL: z.string().default('http://localhost:5173'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  ENABLE_DEMO_LOGIN: z
    .string()
    .default('false')
    .transform((value) => value.toLowerCase() === 'true'),
  DEMO_PASSWORD: optionalString,

  DATABASE_URL: z.string().min(1, 'DATABASE_URL là bắt buộc'),
  DATABASE_READONLY_URL: optionalString,
  REDIS_URL: z.string().default('redis://localhost:6379'),
  UPLOAD_DIR: optionalString,

  JWT_ACCESS_SECRET: z.string().min(32).default('dev_access_secret_change_me_min_32_chars'),
  JWT_REFRESH_SECRET: z.string().min(32).default('dev_refresh_secret_change_me_min_32_chars'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_DAYS: z.coerce.number().int().positive().default(7),
  VIETQR_WEBHOOK_SECRET: optionalString,

  AI_BASE_URL: optionalString,
  AI_API_KEY: optionalString,
  AI_MODEL_DEFAULT: z.string().default('bee-tok/deepseek-v4.1-flash-1214'),
  AI_MODEL_FAST: z.string().default('deepseek/deepseek-v4.1-flash-1214'),
  AI_EMBEDDING_BASE_URL: optionalString,
  AI_EMBEDDING_API_KEY: optionalString,
  AI_EMBEDDING_MODEL: optionalString,

  SMTP_HOST: optionalString,
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: optionalString,
  SMTP_PASS: optionalString,
  SMTP_FROM: z.string().default('Meridian English <noreply@meridian.edu.vn>'),

  VIETQR_BANK_BIN: z.string().default('970422'),
  VIETQR_ACCOUNT_NO: z.string().default('0123456789'),
  VIETQR_ACCOUNT_NAME: z.string().default('MERIDIAN ENGLISH CENTER'),
});

export type AppConfig = z.infer<typeof envSchema> & {
  uploadDir: string;
  isAiConfigured: boolean;
  isEmbeddingConfigured: boolean;
  isSmtpConfigured: boolean;
};

function loadConfig(): AppConfig {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const messages = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Cấu hình môi trường không hợp lệ: ${messages}`);
  }
  const data = parsed.data;
  return {
    ...data,
    uploadDir: data.UPLOAD_DIR ? path.resolve(data.UPLOAD_DIR) : path.resolve(process.cwd(), 'uploads'),
    isAiConfigured: Boolean(data.AI_BASE_URL && data.AI_API_KEY),
    isEmbeddingConfigured: Boolean(
      (data.AI_EMBEDDING_BASE_URL || data.AI_BASE_URL) &&
        (data.AI_EMBEDDING_API_KEY || data.AI_API_KEY) &&
        data.AI_EMBEDDING_MODEL,
    ),
    isSmtpConfigured: Boolean(data.SMTP_HOST && data.SMTP_USER && data.SMTP_PASS),
  };
}

export const env = loadConfig();
