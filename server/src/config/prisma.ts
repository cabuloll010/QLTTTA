import { PrismaClient } from '@prisma/client';
import { env } from './env';

declare global {
  // eslint-disable-next-line no-var
  var prismaClient: PrismaClient | undefined;
}

export const prisma =
  global.prismaClient ??
  new PrismaClient({
    datasourceUrl: env.DATABASE_URL,
    log: env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

if (env.NODE_ENV !== 'production') {
  global.prismaClient = prisma;
}

/**
 * Read-only pool used only by the AI Text-to-SQL module (role ai_readonly).
 * Returns null when DATABASE_READONLY_URL is not configured, so callers can fall back safely.
 */
export function createReadonlyPrisma(): PrismaClient | null {
  if (!env.DATABASE_READONLY_URL) return null;
  return new PrismaClient({
    datasourceUrl: env.DATABASE_READONLY_URL,
    log: ['error'],
  });
}
