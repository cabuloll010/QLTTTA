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

const FORBIDDEN = /;|--|\/\*|\*\/|\b(?:INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE|COPY|GRANT|REVOKE|CALL|DO|EXECUTE|MERGE|VACUUM|ANALYZE|REFRESH|SET|RESET|BEGIN|COMMIT|ROLLBACK|PREPARE|DEALLOCATE|DECLARE|FETCH|MOVE|LOCK|LISTEN|NOTIFY|INTO|RETURNING|RECURSIVE)\b|\bpg_[a-z0-9_]*\b|\b(?:information_schema|pg_catalog|dblink|lo_import|lo_export|current_setting|set_config|query_to_xml|txid_current|nextval|setval|version|current_database|current_user|session_user)\b/i;

export interface SqlValidation {
  sql: string;
  viewNames: string[];
}

/** Accept only a single SELECT/CTE reading the explicit v_ai_* whitelist. */
export function validateAiSql(input: string): SqlValidation {
  const sql = input.trim();
  if (!sql || sql.length > 8000) throw new AppError(400, 'AI_SQL_BLOCKED', 'Câu truy vấn AI rỗng hoặc vượt giới hạn');
  if (FORBIDDEN.test(sql)) throw new AppError(400, 'AI_SQL_BLOCKED', 'Truy vấn chứa cú pháp bị cấm');
  if (!/^\s*(?:SELECT|WITH)\b/i.test(sql)) throw new AppError(400, 'AI_SQL_BLOCKED', 'Chỉ cho phép truy vấn SELECT');
  if (sql.includes('\\')) throw new AppError(400, 'AI_SQL_BLOCKED', 'Truy vấn chứa ký tự thoát bị cấm');

  // Preserve quoted identifiers for allowlist checks while neutralizing string literals.
  const normalized = sql.replace(/'(?:''|[^'])*'/g, "''");
  if (/\b(?:FROM|JOIN)\s+[a-z_][a-z0-9_]*\s*\.|"[a-z_][a-z0-9_]*"\s*\.\s*"/i.test(normalized)) {
    throw new AppError(400, 'AI_SQL_BLOCKED', 'Không cho phép truy vấn schema hoặc hàm SQL');
  }
  const cteNames = new Set(Array.from(normalized.matchAll(/(?:\bWITH\b|,)\s*(?:"([a-z_][a-z0-9_]*)"|([a-z_][a-z0-9_]*))\s+AS\s*\(/gi)).map((match) => (match[1] ?? match[2] ?? '').toLowerCase()));
  const refs = Array.from(normalized.matchAll(/\b(?:FROM|JOIN)\s+(?:"([^"]+)"|([a-z_][a-z0-9_]*))/gi));
  if (refs.length === 0) throw new AppError(400, 'AI_SQL_BLOCKED', 'Truy vấn phải đọc từ view AI được cấp quyền');
  if (refs.some((match) => match[1] !== undefined && match[1].toLowerCase() !== match[1])) {
    throw new AppError(400, 'AI_SQL_BLOCKED', 'Tên view phải viết thường không dùng định danh trích dẫn lạ');
  }
  const viewNames = refs.map((match) => (match[1] ?? match[2] ?? '').toLowerCase()).filter((name) => !cteNames.has(name));
  if (viewNames.length === 0) throw new AppError(400, 'AI_SQL_BLOCKED', 'Truy vấn phải đọc từ view AI được cấp quyền');
  if (viewNames.some((name) => !AI_VIEW_ALLOWLIST.has(name))) throw new AppError(400, 'AI_SQL_BLOCKED', 'Chỉ được truy vấn 8 view dữ liệu AI đã cấp quyền');

  // Comma joins can smuggle additional tables past a single FROM/JOIN token.
  if (/\bFROM\s+(?:"[^"]+"|[a-z_][a-z0-9_]*)(?:\s+(?:AS\s+)?(?!WHERE\b|GROUP\b|ORDER\b|LIMIT\b|JOIN\b|LEFT\b|RIGHT\b|INNER\b|FULL\b|CROSS\b|UNION\b)[a-z_][a-z0-9_]*)?\s*,/i.test(normalized)) {
    throw new AppError(400, 'AI_SQL_BLOCKED', 'Không cho phép nối bảng bằng dấu phẩy');
  }
  if (/\b(?:FROM|JOIN)\s+[a-z_][a-z0-9_]*\s*\(/i.test(normalized)) {
    throw new AppError(400, 'AI_SQL_BLOCKED', 'Không cho phép truy vấn schema hoặc hàm SQL');
  }
  if (/\b(?:FUNCTION|PROCEDURE)\b/i.test(normalized)) throw new AppError(400, 'AI_SQL_BLOCKED', 'Truy vấn chứa cú pháp bị cấm');
  if ((normalized.match(/\bSELECT\b/gi) ?? []).length > 8) throw new AppError(400, 'AI_SQL_BLOCKED', 'Truy vấn có cấu trúc lồng quá sâu');
  const limits = Array.from(sql.matchAll(/\bLIMIT\s+(\d+)\b/gi));
  if (limits.length > 1 || limits.some((match) => Number(match[1]) > 200)) throw new AppError(400, 'AI_SQL_BLOCKED', 'LIMIT không được vượt quá 200');
  return { sql: limits.length === 0 ? `${sql} LIMIT 200` : sql, viewNames };
}
