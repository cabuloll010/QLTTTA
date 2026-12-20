import { Router, type Request, type Response } from 'express';
import { env } from '../../config/env';
import { prisma } from '../../config/prisma';
import { getRedis } from '../../config/redis';

export const healthRouter = Router();

/**
 * @openapi
 * /api/health:
 *   get:
 *     summary: Kiểm tra tình trạng API, PostgreSQL và Redis
 *     tags: [Hệ thống]
 *     responses:
 *       200:
 *         description: Hệ thống hoạt động (có thể ở trạng thái degraded cho Redis)
 *       503:
 *         description: PostgreSQL không kết nối được
 */
healthRouter.get('/', async (_req: Request, res: Response) => {
  let db: 'up' | 'down' = 'up';
  let redis: 'up' | 'down' = 'up';

  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    db = 'down';
  }

  try {
    const pong = await getRedis().ping();
    redis = pong === 'PONG' ? 'up' : 'down';
  } catch {
    redis = 'down';
  }

  const status = db === 'down' ? 'down' : redis === 'down' ? 'degraded' : 'ok';
  res.status(db === 'down' ? 503 : 200).json({
    success: true,
    data: {
      status,
      services: { database: db, redis },
      integrations: {
        ai: env.isAiConfigured ? 'configured' : 'fallback',
        smtp: env.isSmtpConfigured ? 'configured' : 'fallback',
      },
      demoLogin: env.ENABLE_DEMO_LOGIN,
    },
  });
});
