import { io, type Socket } from 'socket.io-client';
import { getAccessToken } from './api';
let connection: Socket | null = null;
export function getSocket(): Socket | null {
  const token = getAccessToken();
  if (!token) return null;
  if (!connection) connection = io('/', { path: '/socket.io', autoConnect: false, transports: ['websocket', 'polling'], auth: { token } });
  connection.auth = { token };
  if (!connection.connected) connection.connect();
  return connection;
}
export function disconnectSocket(): void { connection?.disconnect(); connection = null; }
