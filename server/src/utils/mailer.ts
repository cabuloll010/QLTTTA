import nodemailer, { type Transporter } from 'nodemailer';
import { env } from '../config/env';
import { logger } from '../config/logger';

let transport: Transporter | null = null;

/** Email is an optional integration in local/dev; return false when unavailable. */
export async function sendMail(input: {
  to: string;
  subject: string;
  text: string;
  html?: string;
  attachments?: Array<{ filename: string; content: Buffer; contentType?: string }>;
}): Promise<boolean> {
  if (!env.isSmtpConfigured) {
    logger.warn('Bỏ qua gửi email vì SMTP chưa được cấu hình');
    return false;
  }

  try {
    transport ??= nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
      connectionTimeout: 5000,
      greetingTimeout: 5000,
      socketTimeout: 7000,
    });
    await transport.sendMail({ from: env.SMTP_FROM, ...input });
    return true;
  } catch (error) {
    logger.warn('Gửi email thất bại; nghiệp vụ chính vẫn tiếp tục', {
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return false;
  }
}
