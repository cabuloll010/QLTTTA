import type { Request, Response } from 'express';
import type { AuthContext } from '../../middlewares/auth';
import { sendSuccess } from '../../utils/apiResponse';
import { addTicketMessage, broadcastNotification, createTicket, getTicket, listNotifications, listTickets, markNotificationsRead, updateTicket } from './support.service';
import type { NotificationCreateInput, NotificationListQuery, NotificationReadInput, TicketCreateInput, TicketListQuery, TicketUpdateInput } from './support.schema';
function ctx(req: Request): AuthContext { if (!req.auth) throw new Error('Support controller requires authentication'); return req.auth; }
const param = (req: Request, key: string) => { const v = req.params[key]; return Array.isArray(v) ? v[0] : v ?? ''; };
export async function listNotificationsController(req: Request, res: Response) { const query = req.validatedQuery as NotificationListQuery; const result = await listNotifications(ctx(req), query); sendSuccess(res, { rows: result.rows, unreadCount: result.unreadCount }, { page: query.page, limit: query.limit, total: result.total, totalPages: Math.max(1, Math.ceil(result.total / query.limit)) }); }
export async function markNotificationsReadController(req: Request, res: Response) { sendSuccess(res, await markNotificationsRead(ctx(req), req.body as NotificationReadInput)); }
export async function broadcastNotificationController(req: Request, res: Response) { const result = await broadcastNotification(ctx(req), req.body as NotificationCreateInput, req); sendSuccess(res, { created: result.created, emailed: result.emailed }); }
export async function listTicketsController(req: Request, res: Response) { const query = req.validatedQuery as TicketListQuery; const result = await listTickets(ctx(req), query); sendSuccess(res, { rows: result.rows }, { page: query.page, limit: query.limit, total: result.total, totalPages: Math.max(1, Math.ceil(result.total / query.limit)) }); }
export async function createTicketController(req: Request, res: Response) { sendSuccess(res, await createTicket(ctx(req), req.body as TicketCreateInput, req), undefined, 201); }
export async function getTicketController(req: Request, res: Response) { sendSuccess(res, await getTicket(ctx(req), param(req, 'ticketId'))); }
export async function addTicketMessageController(req: Request, res: Response) { sendSuccess(res, await addTicketMessage(ctx(req), param(req, 'ticketId'), (req.body as { content: string }).content, req), undefined, 201); }
export async function updateTicketController(req: Request, res: Response) { sendSuccess(res, await updateTicket(ctx(req), param(req, 'ticketId'), req.body as TicketUpdateInput, req)); }
