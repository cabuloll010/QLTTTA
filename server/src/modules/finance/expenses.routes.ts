import { Router } from 'express';
import { authenticate } from '../../middlewares/auth';
import { asyncHandler } from '../../middlewares/errorHandler';
import { requirePermission } from '../../middlewares/rbac';
import { validateBody } from '../../middlewares/validate';
import { validateQuery } from '../../middlewares/validateQuery';
import { createExpenseController, deleteExpenseController, listExpensesController, profitReportController, updateExpenseController } from './expenses.controller';
import { createExpenseSchema, expenseListSchema, profitReportSchema, updateExpenseSchema } from './expenses.schema';

export const expensesRouter = Router();
expensesRouter.use(authenticate);

/**
 * @openapi
 * /api/finance/expenses:
 *   get:
 *     summary: Danh sách khoản chi vận hành có lọc theo chi nhánh, loại và ngày
 *     tags: [Tài chính — Thu chi & Lợi nhuận]
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: query, name: branchId, schema: { type: string, format: uuid } }
 *       - { in: query, name: category, schema: { type: string, enum: [RENT, SALARY, UTILITY, MARKETING, MAINTENANCE, OTHER] } }
 *       - { in: query, name: from, schema: { type: string, format: date } }
 *       - { in: query, name: to, schema: { type: string, format: date } }
 *       - { in: query, name: q, schema: { type: string } }
 *     responses: { 200: { description: Danh sách khoản chi và tổng chi trong bộ lọc } }
 *   post:
 *     summary: Ghi nhận khoản chi vận hành theo chi nhánh
 *     tags: [Tài chính — Thu chi & Lợi nhuận]
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { type: object, required: [category, title, amount, expenseDate], properties: { branchId: { type: string, format: uuid }, category: { type: string, enum: [RENT, SALARY, UTILITY, MARKETING, MAINTENANCE, OTHER] }, title: { type: string }, amount: { type: number }, expenseDate: { type: string }, note: { type: string } } }
 *     responses: { 201: { description: Khoản chi đã ghi nhận }, 403: { description: FORBIDDEN } }
 */
expensesRouter.get('/expenses', requirePermission('finance.pnl_view'), validateQuery(expenseListSchema), asyncHandler(listExpensesController));
expensesRouter.post('/expenses', requirePermission('finance.expense_manage'), validateBody(createExpenseSchema), asyncHandler(createExpenseController));
expensesRouter.put('/expenses/:expenseId', requirePermission('finance.expense_manage'), validateBody(updateExpenseSchema), asyncHandler(updateExpenseController));
expensesRouter.delete('/expenses/:expenseId', requirePermission('finance.expense_manage'), asyncHandler(deleteExpenseController));

/**
 * @openapi
 * /api/finance/reports/profit:
 *   get:
 *     summary: Báo cáo doanh thu thực thu, công nợ, chi phí, lương và lợi nhuận ròng theo chi nhánh/khóa học
 *     description: Doanh thu ghi nhận theo hóa đơn không hủy tạo trong kỳ; thực thu lấy từ Payment PAID; công nợ là khoản còn phải thu của hóa đơn trong kỳ; chi phí theo Expense.expenseDate; lương gồm APPROVED/PAID (có thể bật includeDraftPayroll cho báo cáo nội bộ).
 *     tags: [Tài chính — Thu chi & Lợi nhuận]
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: query, name: from, schema: { type: string, format: date } }
 *       - { in: query, name: to, schema: { type: string, format: date } }
 *       - { in: query, name: branchId, schema: { type: string, format: uuid } }
 *       - { in: query, name: periodType, schema: { type: string, enum: [DAY, MONTH], default: MONTH } }
 *       - { in: query, name: includeDraftPayroll, schema: { type: boolean, default: false } }
 *     responses: { 200: { description: Báo cáo tổng hợp, timeline và chi tiết chi nhánh/khóa học } }
 */
expensesRouter.get('/reports/profit', requirePermission('finance.pnl_view'), validateQuery(profitReportSchema), asyncHandler(profitReportController));
