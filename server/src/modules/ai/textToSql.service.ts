import { env } from '../../config/env';
import { createReadonlyPrisma } from '../../config/prisma';
import { prisma } from '../../config/prisma';
import type { AuthContext } from '../../middlewares/auth';
import { AppError } from '../../utils/apiResponse';
import { requestAiText } from '../../utils/aiClient';
import { validateAiSql } from './sqlGuard';
import { redactSqlForLog, safeLogError, safePromptSummary } from '../../utils/aiLog';

export const SAMPLE_QUESTIONS = [
  'Tháng này còn những học viên nào quá hạn đóng học phí và tổng công nợ là bao nhiêu?',
  'Lớp nào có tỷ lệ chuyên cần dưới 75% hoặc tỷ lệ lấp đầy dưới 50% trong 2 tuần qua?',
  'Có bao nhiêu học viên sắp kết thúc khóa trong 30 ngày tới?',
  'Danh sách học viên có nguy cơ bỏ học cao nhất là ai?',
  'Doanh thu, chi phí lương và lợi nhuận ròng theo từng chi nhánh trong 6 tháng gần nhất?',
  'Tỷ lệ chuyển đổi từ Lead sang Ghi danh của từng tư vấn viên là bao nhiêu?',
  'Giảng viên nào có tổng giờ dạy cao nhất trong tháng này?',
  'Khóa học nào có tỷ lệ học viên đạt chứng chỉ thấp nhất?',
];

const VIEW_COLUMNS = [
  'v_ai_overdue_tuition: invoiceNumber, branch_name, student_name, studentCode, class_name, totalAmount, paidAmount, debt_amount, dueDate, status',
  'v_ai_class_attendance: class_code, class_name, branch_name, course_name, maxStudents, active_students, fill_rate_pct, attendance_rate_pct, class_status',
  'v_ai_expiring_enrollments: studentCode, student_name, phone, branch_name, class_name, endDate, remaining_sessions, retentionNotified',
  'v_ai_dropout_risk: studentCode, student_name, branch_name, class_name, dropoutRiskScore, dropoutRiskNote, absent_count',
  'v_ai_branch_finance_monthly: branch_name, month_key, revenue, payroll_cost, other_expense, net_profit',
  'v_ai_lead_conversion: counselor_name, branch_name, total_leads, enrolled_leads, conversion_rate_pct',
  'v_ai_teacher_hours: teacherCode, teacher_name, monthKey, total_hours, total_teaching_fee, payroll_status',
  'v_ai_course_pass_rate: course_code, course_name, track, completed_enrollments, certified_count, pass_rate_pct',
].join('\n');

const SYSTEM_PROMPT = `Bạn là trợ lý SQL chỉ đọc cho Meridian English ERP. Chỉ được tạo ĐÚNG MỘT câu SELECT (hoặc WITH ... SELECT) bằng PostgreSQL, đọc duy nhất các view sau:\n${VIEW_COLUMNS}\nKhông dùng dấu chấm phẩy, comment, WITH RECURSIVE, SELECT INTO, hàm hệ thống hay bảng khác. Luôn thêm LIMIT <= 200. Trả về SQL thuần, không markdown, không giải thích.`;

type Row = Record<string, unknown>;
interface ChartSuggestion { type: 'bar' | 'line' | 'pie' | 'table'; xKey: string | null; yKey: string | null; label: string; }

function normalizeQuestion(question: string) { return question.replace(/\s+/g, ' ').trim().slice(0, 1000); }
function normalizeSql(raw: string) { return raw.trim().replace(/^```(?:sql)?\s*/i, '').replace(/\s*```$/i, '').trim(); }
function serializeValue(value: unknown): unknown {
  if (typeof value === 'bigint') return Number(value);
  if (value instanceof Date) return value.toISOString();
  if (value !== null && typeof value === 'object' && 'toNumber' in (value as object)) {
    try { return Number(value); } catch { return String(value); }
  }
  return value;
}
function safeRows(rows: Row[]): Row[] { return rows.slice(0, 200).map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, serializeValue(value)]))); }
function columnsOf(rows: Row[]) { return rows.length > 0 ? Object.keys(rows[0]) : []; }
function numericKey(rows: Row[], columns: string[]): string | null {
  for (const column of columns) {
    const values = rows.map((row) => row[column]).filter((value) => value !== null && value !== undefined);
    if (values.length > 0 && values.every((value) => typeof value === 'number' || (typeof value === 'string' && value !== '' && !Number.isNaN(Number(value))))) return column;
  }
  return null;
}
function chartFor(rows: Row[], sql: string): ChartSuggestion {
  const columns = columnsOf(rows);
  const yKey = numericKey(rows, columns);
  const xKey = columns.find((column) => column !== yKey && /month|date|name|code|branch|class|course|student|teacher|status/i.test(column)) ?? columns.find((column) => column !== yKey) ?? null;
  if (!yKey || !xKey) return { type: 'table', xKey, yKey, label: 'Bảng kết quả' };
  if (/month|month_key/i.test(xKey)) return { type: 'line', xKey, yKey, label: `Xu hướng ${yKey} theo ${xKey}` };
  if (rows.length <= 6 && /rate|pct|status|cost|profit/i.test(yKey)) return { type: 'pie', xKey, yKey, label: `Tỷ trọng ${yKey} theo ${xKey}` };
  return { type: 'bar', xKey, yKey, label: `${yKey} theo ${xKey}` };
}
function assertCanUse(ctx: AuthContext) {
  // The views expose chain-wide student and finance data. Until branch-filtered views exist,
  // only chain administrators may execute arbitrary natural-language queries.
  if (!ctx.permissions.has('system.manage')) {
    throw new AppError(403, 'FORBIDDEN', 'Trợ lý Text-to-SQL hiện chỉ dành cho quản trị viên toàn chuỗi');
  }
}

export function listSampleQuestions() { return SAMPLE_QUESTIONS.map((question, index) => ({ id: index + 1, question })); }

export async function askTextToSql(ctx: AuthContext, rawQuestion: string) {
  assertCanUse(ctx);
  const question = normalizeQuestion(rawQuestion);
  const promptSummary = safePromptSummary('TEXT_TO_SQL', question, 'text_to_sql');
  const started = Date.now();
  const model = env.AI_MODEL_DEFAULT;
  const attemptLog = await requestAiText({ feature: 'TEXT_TO_SQL', userId: ctx.id, system: SYSTEM_PROMPT, prompt: `CÂU HỎI: ${question}\nHãy trả về một câu SQL đọc dữ liệu thật từ các view v_ai_*.`, timeoutMs: 15000, maxAttempts: 2, skipLog: true });
  if (!attemptLog.ok || !attemptLog.text) {
    await prisma.aiQueryLog.create({ data: { userId: ctx.id, feature: 'TEXT_TO_SQL', model, promptSummary, status: attemptLog.reason === 'not_configured' ? 'ERROR' : 'ERROR', latencyMs: Date.now() - started, errorMessage: attemptLog.reason === 'not_configured' ? 'AI chưa được cấu hình' : 'Không sinh được SQL' } });
    return { available: false, message: 'Trợ lý AI chưa được cấu hình hoặc tạm thời không khả dụng. Vui lòng thử lại sau.', sql: null, columns: [] as string[], rows: [] as Row[], chart: { type: 'table', xKey: null, yKey: null, label: 'Chưa có dữ liệu' } as ChartSuggestion, samples: listSampleQuestions(), total: 0 };
  }
  const generated = normalizeSql(attemptLog.text);
  try {
    const checked = validateAiSql(generated);
    const readonly = createReadonlyPrisma();
    if (!readonly) throw new AppError(503, 'AI_SQL_UNAVAILABLE', 'Chưa cấu hình kết nối chỉ đọc cho AI');
    try {
      const rawRows = await readonly.$transaction(async (tx) => {
        await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
        await tx.$executeRawUnsafe("SET LOCAL statement_timeout = '5000'");
        return tx.$queryRawUnsafe<Row[]>(checked.sql);
      }, { timeout: 6000, maxWait: 2000, isolationLevel: 'ReadCommitted' });
      const rows = safeRows(rawRows);
      const columns = columnsOf(rows);
      await prisma.aiQueryLog.create({ data: { userId: ctx.id, feature: 'TEXT_TO_SQL', model, promptSummary, generatedSql: redactSqlForLog(checked.sql), status: 'SUCCESS', latencyMs: Date.now() - started } });
      return { available: true, message: `Đã truy vấn ${rows.length} dòng từ dữ liệu thật.`, sql: checked.sql, columns, rows, chart: chartFor(rows, checked.sql), samples: listSampleQuestions(), total: rawRows.length };
    } finally {
      await readonly.$disconnect().catch(() => undefined);
    }
  } catch (error) {
    const blocked = error instanceof AppError && error.code === 'AI_SQL_BLOCKED';
    const message = error instanceof AppError ? error.message : 'Truy vấn AI thất bại hoặc vượt quá thời gian cho phép.';
    await prisma.aiQueryLog.create({ data: { userId: ctx.id, feature: 'TEXT_TO_SQL', model, promptSummary, generatedSql: redactSqlForLog(generated), status: blocked ? 'BLOCKED' : 'ERROR', latencyMs: Date.now() - started, errorMessage: safeLogError(message) } });
    if (blocked) throw error;
    return { available: false, message, sql: blocked ? null : generated, columns: [] as string[], rows: [] as Row[], chart: { type: 'table', xKey: null, yKey: null, label: 'Chưa có dữ liệu' } as ChartSuggestion, samples: listSampleQuestions(), total: 0 };
  }
}
