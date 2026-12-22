import { AppError } from '../../utils/apiResponse';

export const AI_VIEW_ALLOWLIST = new Set([
  'v_ai_overdue_tuition',
  'v_ai_class_attendance',
  'v_ai_expiring_enrollments',
  'v_ai_dropout_risk',
  'v_ai_branch_finance_monthly',
  'v_ai_lead_conversion',
  'v_ai_teacher_hours',
  'v_ai_course_pass_rate',
]);

const FORBIDDEN = /;|--|\/\*|\*\/|\$\$|\$[a-z_][a-z0-9_]*\$|\\|\b(?:INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE|COPY|GRANT|REVOKE|CALL|DO|EXECUTE|MERGE|VACUUM|ANALYZE|REFRESH|SET|RESET|BEGIN|COMMIT|ROLLBACK|PREPARE|DEALLOCATE|DECLARE|FETCH|MOVE|LOCK|LISTEN|NOTIFY|INTO|RETURNING|RECURSIVE|UNION|INTERSECT|EXCEPT|LATERAL|WINDOW|TABLE|VALUES)\b|\b(?:pg_[a-z0-9_]*|information_schema|pg_catalog|dblink|lo_import|lo_export|pg_sleep|set_config|current_setting|query_to_xml|txid_current|nextval|setval|version|current_database|current_user|session_user)\b/i;
const SQL_FUNCTIONS = /\b[a-z_][a-z0-9_]*\s*\(/i;
const IDENTIFIER = '[a-z_][a-z0-9_]*';

export interface SqlValidation {
  sql: string;
  viewNames: string[];
}

/** Deliberately narrow single-view SELECT grammar; no CTE, JOIN, subquery, UNION or functions. */
export function validateAiSql(input: string): SqlValidation {
  const sql = input.trim();
  if (!sql || sql.length > 8000) throw new AppError(400, 'AI_SQL_BLOCKED', 'Câu truy vấn AI rỗng hoặc vượt giới hạn');
  if (FORBIDDEN.test(sql)) throw new AppError(400, 'AI_SQL_BLOCKED', 'Truy vấn chứa cú pháp bị cấm');
  if (!/^SELECT\s+/i.test(sql)) throw new AppError(400, 'AI_SQL_BLOCKED', 'Chỉ cho phép một câu SELECT trực tiếp');
  // Quoted identifiers/literals can desynchronize regex validation; generated SQL does not need them.
  if (/['"`()]/.test(sql)) throw new AppError(400, 'AI_SQL_BLOCKED', 'Không cho phép chuỗi, định danh trích dẫn hoặc truy vấn lồng');
  if (SQL_FUNCTIONS.test(sql)) throw new AppError(400, 'AI_SQL_BLOCKED', 'Không cho phép gọi hàm SQL');

  const fromMatches = Array.from(sql.matchAll(/\bFROM\s+([^\s,]+)/gi));
  if (fromMatches.length !== 1) throw new AppError(400, 'AI_SQL_BLOCKED', 'Truy vấn chỉ được đọc từ một view AI');
  const viewName = fromMatches[0]?.[1]?.toLowerCase() ?? '';
  if (!AI_VIEW_ALLOWLIST.has(viewName)) throw new AppError(400, 'AI_SQL_BLOCKED', 'Chỉ được truy vấn 8 view dữ liệu AI đã cấp quyền');
  const fromEnd = (fromMatches[0]?.index ?? 0) + (fromMatches[0]?.[0].length ?? 0);
  const tail = sql.slice(fromEnd);
  if (/\b(?:FROM|JOIN)\b|,/.test(tail)) throw new AppError(400, 'AI_SQL_BLOCKED', 'Không cho phép join, comma-join hoặc subquery');
  // At most one top-level LIMIT; reject non-integer, OFFSET, or oversized values.
  const limitMatches = Array.from(sql.matchAll(/\bLIMIT\s+(\d+)\b/gi));
  if (limitMatches.length > 1 || limitMatches.some((match) => Number(match[1]) > 200)) throw new AppError(400, 'AI_SQL_BLOCKED', 'LIMIT không được vượt quá 200');
  if (/\bOFFSET\b/i.test(sql)) throw new AppError(400, 'AI_SQL_BLOCKED', 'Không cho phép OFFSET');
  if (/\bLIMIT\b/i.test(sql) && limitMatches.length !== 1) throw new AppError(400, 'AI_SQL_BLOCKED', 'LIMIT phải là số nguyên tối đa 200');

  // Add a final bound. With no parentheses, CTEs or set operators, it applies to this sole SELECT.
  return { sql: limitMatches.length === 0 ? `${sql} LIMIT 200` : sql, viewNames: [viewName] };
}
