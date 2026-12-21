import { Router } from 'express';
import { authenticate } from '../../middlewares/auth';
import { asyncHandler } from '../../middlewares/errorHandler';
import { requirePermission } from '../../middlewares/rbac';
import { validateBody } from '../../middlewares/validate';
import { validateQuery } from '../../middlewares/validateQuery';
import { addTicketMessageController, broadcastNotificationController, createTicketController, getTicketController, listNotificationsController, listTicketsController, markNotificationsReadController, updateTicketController } from './support.controller';
import { runAlertSweep } from '../../jobs/alerts.job';
import { notificationCreateSchema, notificationListSchema, notificationReadSchema, ticketCreateSchema, ticketListSchema, ticketMessageSchema, ticketUpdateSchema } from './support.schema';
export const supportRouter = Router(); supportRouter.use(authenticate);
/** @openapi
 * /api/notifications:
 *   get:
 *     summary: Thông báo của tài khoản hiện tại, kèm số chưa đọc
 *     tags: [Thông báo & Ticket]
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: query, name: unreadOnly, schema: { type: boolean } }, { in: query, name: page, schema: { type: integer, default: 1 } }, { in: query, name: limit, schema: { type: integer, default: 20 } }]
 *     responses: { 200: { description: Danh sách thông báo riêng tư của người dùng } }
 */
supportRouter.get('/notifications', requirePermission('notification.view'), validateQuery(notificationListSchema), asyncHandler(listNotificationsController));
supportRouter.put('/notifications/read', requirePermission('notification.view'), validateBody(notificationReadSchema), asyncHandler(markNotificationsReadController));
supportRouter.post('/notifications/broadcast', requirePermission('notification.broadcast'), validateBody(notificationCreateSchema), asyncHandler(broadcastNotificationController));
/** @openapi
 * /api/tickets:
 *   get:
 *     summary: Ticket của học viên/tài khoản hoặc ticket được gán cho nhân viên
 *     tags: [Thông báo & Ticket]
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: query, name: status, schema: { type: string, enum: [OPEN, IN_PROGRESS, RESOLVED, CLOSED] } }, { in: query, name: q, schema: { type: string } }]
 *     responses: { 200: { description: Danh sách ticket trong phạm vi sở hữu/chi nhánh } }
 *   post:
 *     summary: Tạo ticket hỗ trợ và tin nhắn mở đầu
 *     tags: [Thông báo & Ticket]
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { type: object, required: [category, subject, content], properties: { category: { type: string }, subject: { type: string }, content: { type: string }, priority: { type: string } } }
 *     responses: { 201: { description: Ticket đã tạo } }
 */
supportRouter.get('/tickets', requirePermission('ticket.view'), validateQuery(ticketListSchema), asyncHandler(listTicketsController));
supportRouter.post('/tickets', requirePermission('ticket.create'), validateBody(ticketCreateSchema), asyncHandler(createTicketController));
supportRouter.get('/tickets/:ticketId', requirePermission('ticket.view'), asyncHandler(getTicketController));
supportRouter.post('/tickets/:ticketId/messages', requirePermission('ticket.create'), validateBody(ticketMessageSchema), asyncHandler(addTicketMessageController));
supportRouter.put('/tickets/:ticketId', requirePermission('ticket.resolve'), validateBody(ticketUpdateSchema), asyncHandler(updateTicketController));

/** @openapi
 * /api/notifications/jobs/alerts/run:
 *   post:
 *     summary: Chạy thủ công job cảnh báo đa điều kiện (dùng cho kiểm thử/demo)
 *     tags: [Thông báo & Ticket]
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Kết quả sweep cảnh báo theo loại } }
 */
supportRouter.post('/notifications/jobs/alerts/run', requirePermission('notification.broadcast'), asyncHandler(async (_req, res) => { const result = await runAlertSweep(); res.status(200).json({ success: true, data: result }); }));
