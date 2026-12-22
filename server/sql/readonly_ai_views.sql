-- ============================================================================
-- Meridian English ERP — Read-only SQL Views & AuditLog Immutability Trigger
-- Chạy SAU khi `npx prisma migrate dev` hoàn tất.
-- Mật khẩu role ai_readonly được cấu hình cục bộ riêng; đồng bộ DATABASE_READONLY_URL trong .env trước khi áp dụng.
-- ============================================================================

-- 1. Trigger chặn sửa/xóa bảng AuditLog ở tầng Database (bất biến tuyệt đối)
CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'AuditLog is append-only: % is forbidden', TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_log_no_update ON "AuditLog";
CREATE TRIGGER trg_audit_log_no_update
  BEFORE UPDATE OR DELETE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();

-- 2. Tạo 8 SQL Views chỉ đọc dành riêng cho AI Text-to-SQL
CREATE OR REPLACE VIEW v_ai_overdue_tuition AS
SELECT
  i."invoiceNumber",
  b."name" AS branch_name,
  u."fullName" AS student_name,
  sp."studentCode",
  c."name" AS class_name,
  i."totalAmount",
  i."paidAmount",
  (i."totalAmount" - i."paidAmount") AS debt_amount,
  i."dueDate",
  i."status"
FROM "Invoice" i
JOIN "Branch" b ON b."id" = i."branchId"
JOIN "Enrollment" e ON e."id" = i."enrollmentId"
JOIN "StudentProfile" sp ON sp."id" = e."studentId"
JOIN "User" u ON u."id" = sp."userId"
JOIN "Class" c ON c."id" = e."classId"
WHERE i."status" IN ('OVERDUE', 'PARTIAL', 'UNPAID')
  AND (i."totalAmount" - i."paidAmount") > 0;

CREATE OR REPLACE VIEW v_ai_class_attendance AS
SELECT
  c."code" AS class_code,
  c."name" AS class_name,
  b."name" AS branch_name,
  co."name" AS course_name,
  c."maxStudents",
  COUNT(DISTINCT e."id") AS active_students,
  ROUND((COUNT(DISTINCT e."id")::numeric / NULLIF(c."maxStudents", 0)) * 100, 1) AS fill_rate_pct,
  ROUND(
    (COUNT(CASE WHEN a."status" IN ('PRESENT', 'LATE') THEN 1 END)::numeric / NULLIF(COUNT(a."id"), 0)) * 100,
    1
  ) AS attendance_rate_pct,
  c."status" AS class_status
FROM "Class" c
JOIN "Branch" b ON b."id" = c."branchId"
JOIN "Course" co ON co."id" = c."courseId"
LEFT JOIN "Enrollment" e ON e."classId" = c."id" AND e."status" = 'ACTIVE'
LEFT JOIN "ClassSession" cs ON cs."classId" = c."id" AND cs."sessionDate" >= (NOW() - INTERVAL '14 days')
LEFT JOIN "Attendance" a ON a."sessionId" = cs."id"
GROUP BY c."id", b."name", co."name";

CREATE OR REPLACE VIEW v_ai_expiring_enrollments AS
SELECT
  sp."studentCode",
  u."fullName" AS student_name,
  u."phone",
  b."name" AS branch_name,
  c."name" AS class_name,
  c."endDate",
  (e."sessionsBought" - e."sessionsUsed") AS remaining_sessions,
  e."retentionNotified"
FROM "Enrollment" e
JOIN "StudentProfile" sp ON sp."id" = e."studentId"
JOIN "User" u ON u."id" = sp."userId"
JOIN "Class" c ON c."id" = e."classId"
JOIN "Branch" b ON b."id" = c."branchId"
WHERE e."status" = 'ACTIVE'
  AND c."endDate" BETWEEN NOW() AND (NOW() + INTERVAL '30 days');

CREATE OR REPLACE VIEW v_ai_dropout_risk AS
SELECT
  sp."studentCode",
  u."fullName" AS student_name,
  b."name" AS branch_name,
  c."name" AS class_name,
  e."dropoutRiskScore",
  e."dropoutRiskNote",
  COUNT(CASE WHEN a."status" = 'ABSENT' THEN 1 END) AS absent_count
FROM "Enrollment" e
JOIN "StudentProfile" sp ON sp."id" = e."studentId"
JOIN "User" u ON u."id" = sp."userId"
JOIN "Class" c ON c."id" = e."classId"
JOIN "Branch" b ON b."id" = c."branchId"
LEFT JOIN "Attendance" a ON a."enrollmentId" = e."id"
WHERE e."status" = 'ACTIVE'
GROUP BY e."id", sp."studentCode", u."fullName", b."name", c."name"
ORDER BY e."dropoutRiskScore" DESC;

CREATE OR REPLACE VIEW v_ai_branch_finance_monthly AS
WITH rev AS (
  SELECT i."branchId", TO_CHAR(p."paidAt", 'YYYY-MM') AS month_key, SUM(p."amount") AS revenue
  FROM "Payment" p
  JOIN "Invoice" i ON i."id" = p."invoiceId"
  WHERE p."status" = 'PAID' AND p."paidAt" IS NOT NULL
  GROUP BY i."branchId", TO_CHAR(p."paidAt", 'YYYY-MM')
),
exp AS (
  SELECT "branchId", TO_CHAR("expenseDate", 'YYYY-MM') AS month_key, SUM("amount") AS expense
  FROM "Expense"
  GROUP BY "branchId", TO_CHAR("expenseDate", 'YYYY-MM')
),
sal AS (
  SELECT "branchId", "monthKey" AS month_key, SUM("netPay") AS payroll_cost
  FROM "Payroll"
  WHERE "status" IN ('APPROVED', 'PAID')
  GROUP BY "branchId", "monthKey"
),
spine AS (
  SELECT "branchId", month_key FROM rev
  UNION
  SELECT "branchId", month_key FROM exp
  UNION
  SELECT "branchId", month_key FROM sal
)
SELECT
  b."name" AS branch_name,
  s.month_key,
  COALESCE(rev.revenue, 0) AS revenue,
  COALESCE(sal.payroll_cost, 0) AS payroll_cost,
  COALESCE(exp.expense, 0) AS other_expense,
  (COALESCE(rev.revenue, 0) - COALESCE(sal.payroll_cost, 0) - COALESCE(exp.expense, 0)) AS net_profit
FROM spine s
JOIN "Branch" b ON b."id" = s."branchId"
LEFT JOIN rev ON rev."branchId" = s."branchId" AND rev.month_key = s.month_key
LEFT JOIN exp ON exp."branchId" = s."branchId" AND exp.month_key = s.month_key
LEFT JOIN sal ON sal."branchId" = s."branchId" AND sal.month_key = s.month_key;

CREATE OR REPLACE VIEW v_ai_lead_conversion AS
SELECT
  COALESCE(u."fullName", 'Chưa phân công') AS counselor_name,
  b."name" AS branch_name,
  COUNT(l."id") AS total_leads,
  COUNT(CASE WHEN l."status" = 'ENROLLED' THEN 1 END) AS enrolled_leads,
  ROUND(
    (COUNT(CASE WHEN l."status" = 'ENROLLED' THEN 1 END)::numeric / NULLIF(COUNT(l."id"), 0)) * 100,
    1
  ) AS conversion_rate_pct
FROM "Lead" l
LEFT JOIN "User" u ON u."id" = l."counselorId"
LEFT JOIN "Branch" b ON b."id" = l."branchId"
GROUP BY u."fullName", b."name";

CREATE OR REPLACE VIEW v_ai_teacher_hours AS
SELECT
  tp."teacherCode",
  u."fullName" AS teacher_name,
  tl."monthKey",
  SUM(tl."hours") AS total_hours,
  SUM(tl."amount") AS total_teaching_fee,
  COALESCE(pr."status"::text, 'UNCREATED') AS payroll_status
FROM "TeachingLog" tl
JOIN "TeacherProfile" tp ON tp."id" = tl."teacherId"
JOIN "User" u ON u."id" = tp."userId"
LEFT JOIN "Payroll" pr ON pr."teacherId" = tl."teacherId" AND pr."monthKey" = tl."monthKey"
GROUP BY tp."teacherCode", u."fullName", tl."monthKey", pr."status";

CREATE OR REPLACE VIEW v_ai_course_pass_rate AS
SELECT
  co."code" AS course_code,
  co."name" AS course_name,
  co."track",
  COUNT(DISTINCT e."id") AS completed_enrollments,
  COUNT(DISTINCT cert."id") AS certified_count,
  ROUND(
    (COUNT(DISTINCT cert."id")::numeric / NULLIF(COUNT(DISTINCT e."id"), 0)) * 100,
    1
  ) AS pass_rate_pct
FROM "Course" co
JOIN "Class" c ON c."courseId" = co."id"
JOIN "Enrollment" e ON e."classId" = c."id" AND e."status" IN ('COMPLETED', 'DROPPED')
LEFT JOIN "Certificate" cert ON cert."enrollmentId" = e."id" AND cert."status" = 'VALID'
GROUP BY co."id";

-- 3. Tạo PostgreSQL role chỉ đọc tuyệt đối cho AI Text-to-SQL
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ai_readonly') THEN
    CREATE ROLE ai_readonly LOGIN PASSWORD 'CHANGE_ME_AI_READONLY_PASSWORD';
  END IF;
END
$$;

-- Force the least-privileged attributes even when the role already exists.
ALTER ROLE ai_readonly NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;

-- Remove any role membership that could widen privileges or let another role inherit this login.
DO $$
DECLARE membership RECORD;
BEGIN
  FOR membership IN
    SELECT parent.rolname AS granted_role
    FROM pg_auth_members m
    JOIN pg_roles parent ON parent.oid = m.roleid
    JOIN pg_roles member ON member.oid = m.member
    WHERE member.rolname = 'ai_readonly'
  LOOP
    EXECUTE format('REVOKE %I FROM ai_readonly', membership.granted_role);
  END LOOP;

  FOR membership IN
    SELECT member.rolname AS member_role
    FROM pg_auth_members m
    JOIN pg_roles parent ON parent.oid = m.roleid
    JOIN pg_roles member ON member.oid = m.member
    WHERE parent.rolname = 'ai_readonly'
  LOOP
    EXECUTE format('REVOKE ai_readonly FROM %I', membership.member_role);
  END LOOP;
END
$$;

REVOKE ALL ON SCHEMA public FROM ai_readonly;
GRANT USAGE ON SCHEMA public TO ai_readonly;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ai_readonly;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM ai_readonly;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM ai_readonly;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM ai_readonly;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM ai_readonly;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM ai_readonly;

GRANT SELECT ON
  v_ai_overdue_tuition,
  v_ai_class_attendance,
  v_ai_expiring_enrollments,
  v_ai_dropout_risk,
  v_ai_branch_finance_monthly,
  v_ai_lead_conversion,
  v_ai_teacher_hours,
  v_ai_course_pass_rate
TO ai_readonly;
