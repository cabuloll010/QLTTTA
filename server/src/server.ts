import http from 'node:http';
import { createApp } from './app';
import { env } from './config/env';
import { logger } from './config/logger';
import { prisma } from './config/prisma';
import { closeRedis } from './config/redis';
import { closeCertificateBrowser } from './modules/certificates/certificates.service';
import { closeFinanceBrowser } from './modules/finance/finance.service';
import { initializeSocket, closeSocket } from './config/socket';
import { startAlertJob, stopAlertJob } from './jobs/alerts.job';
import { closeReportBrowser } from './modules/reports/reports.service';

const app = createApp();
const server = http.createServer(app);
initializeSocket(server);
startAlertJob();

server.listen(env.PORT, () => {
  logger.info('API đã khởi động', {
    port: env.PORT,
    env: env.NODE_ENV,
    aiConfigured: env.isAiConfigured,
    smtpConfigured: env.isSmtpConfigured,
  });
});

async function shutdown(signal: string): Promise<void> {
  logger.info('Đang tắt server', { signal });
  stopAlertJob();
  server.close();
  await closeSocket();
  await closeCertificateBrowser();
  await closeFinanceBrowser();
  await closeReportBrowser();
  await prisma.$disconnect().catch(() => undefined);
  await closeRedis();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
