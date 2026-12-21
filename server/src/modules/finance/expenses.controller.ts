import type { Request, Response } from 'express';
import type { AuthContext } from '../../middlewares/auth';
import { sendSuccess } from '../../utils/apiResponse';
import { createExpense, deleteExpense, listExpenses, profitReport, updateExpense } from './expenses.service';
import type { CreateExpenseInput, ExpenseListQuery, ProfitReportQuery, UpdateExpenseInput } from './expenses.schema';
function ctx(req: Request): AuthContext { if (!req.auth) throw new Error('Expense controller requires authenticate middleware'); return req.auth; }
const param = (req: Request, name: string) => { const value = req.params[name]; return Array.isArray(value) ? value[0] : value ?? ''; };
export async function listExpensesController(req: Request, res: Response) { const query = req.validatedQuery as ExpenseListQuery; const result = await listExpenses(ctx(req), query); sendSuccess(res, { rows: result.rows, totalAmount: result.totalAmount }, { page: query.page, limit: query.limit, total: result.total, totalPages: Math.max(1, Math.ceil(result.total / query.limit)) }); }
export async function createExpenseController(req: Request, res: Response) { sendSuccess(res, await createExpense(ctx(req), req.body as CreateExpenseInput, req), undefined, 201); }
export async function updateExpenseController(req: Request, res: Response) { sendSuccess(res, await updateExpense(ctx(req), param(req, 'expenseId'), req.body as UpdateExpenseInput, req)); }
export async function deleteExpenseController(req: Request, res: Response) { sendSuccess(res, await deleteExpense(ctx(req), param(req, 'expenseId'), req)); }
export async function profitReportController(req: Request, res: Response) { sendSuccess(res, await profitReport(ctx(req), req.validatedQuery as ProfitReportQuery)); }
