import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import { env } from './env';
import { prisma } from './prisma';
import { loadAuthContext, verifyAccessToken, type AuthContext } from '../middlewares/auth';

let io: Server | null = null;
const SOCKET_USER_KEY = 'authUserId';

/** Room chi nhánh mà tài khoản được phép nghe: quản trị toàn chuỗi nghe mọi chi nhánh; nhân sự xử lý ticket nghe chi nhánh của mình. */
export async function allowedBranchRooms(ctx: AuthContext): Promise<string[]> {
  if (ctx.permissions.has('system.manage')) {
    const branches = await prisma.branch.findMany({ select: { id: true } });
    return ['branch:all', ...branches.map((branch) => `branch:${branch.id}`)];
  }
  if (ctx.permissions.has('ticket.resolve') && ctx.branchId) return [`branch:${ctx.branchId}`];
  return [];
}
function bearerFromHandshake(socket: Socket): string | null {
  const authToken = socket.handshake.auth?.token;
  if (typeof authToken === 'string' && authToken.length > 20) return authToken;
  const authorization = socket.handshake.headers.authorization;
  if (typeof authorization === 'string' && authorization.startsWith('Bearer ')) return authorization.slice(7).trim();
  return null;
}
export function initializeSocket(httpServer: HttpServer): Server {
  if (io) return io;
  io = new Server(httpServer, { cors: { origin: env.CORS_ORIGIN.split(',').map((origin) => origin.trim()), credentials: true }, serveClient: false, maxHttpBufferSize: 64 * 1024 });
  io.use(async (socket, next) => {
    const token = bearerFromHandshake(socket);
    const userId = token ? verifyAccessToken(token) : null;
    if (!userId) { next(new Error('UNAUTHORIZED')); return; }
    try {
      const ctx = await loadAuthContext(userId);
      if (!ctx) { next(new Error('UNAUTHORIZED')); return; }
      socket.data[SOCKET_USER_KEY] = ctx.id;
      await socket.join(`user:${ctx.id}`);
      for (const room of await allowedBranchRooms(ctx)) await socket.join(room);
      next();
    } catch { next(new Error('UNAUTHORIZED')); }
  });
  return io;
}
export function socketServer(): Server | null { return io; }
export function userRoom(userId: string): string { return `user:${userId}`; }
export function emitToUser(userId: string, event: string, payload: unknown): void { io?.to(userRoom(userId)).emit(event, payload); }
export function emitToUsers(userIds: string[], event: string, payload: unknown): void { for (const userId of new Set(userIds)) emitToUser(userId, event, payload); }
export function emitToBranch(branchId: string, event: string, payload: unknown): void { io?.to(branchId === 'all' ? 'branch:all' : `branch:${branchId}`).emit(event, payload); }
export function emitToAll(event: string, payload: unknown): void { io?.emit(event, payload); }
export async function closeSocket(): Promise<void> { const active = io; io = null; if (active) await new Promise<void>((resolve) => active.close(() => resolve())); }
export function socketUserId(socket: Socket): string | null { const value = socket.data[SOCKET_USER_KEY]; return typeof value === 'string' ? value : null; }
export type SocketAuthContext = AuthContext;
