# ARCHITECTURE.md — Kiến trúc Hệ thống Meridian English ERP

## 1. Sơ đồ kiến trúc tổng thể

```text
                       [ Học viên / Giáo viên / Quản lý (Web & Mobile) ]
                                             |
                                           HTTPS
                                             v
                    +-------------------------------------------------+
                    |  Localhost / Docker Compose (không cần domain)  |
                    |  http://localhost:5173 | API: localhost:4000    |
                    +------------------------+------------------------+
                                             |
                     +-----------------------+-----------------------+
                     |                                               |
                     v                                               v
        +------------------------+                    +-----------------------------+
        |  Frontend (React 19)   | <-- WebSocket ---> |  Backend (Express + TS)     |
        |  Vite + Tailwind v4    |    Socket.IO       |  Zod + RBAC + AuditLog      |
        |  shadcn/ui + TanStack  |                    |  Swagger (/api-docs)        |
        +------------------------+                    +---+-----------+---------+---+
                                                          |           |         |
                                       +------------------+           |         +------------------+
                                       v                              v                            v
                        +-----------------------------+   +-----------------------+    +----------------------+
                        | PostgreSQL 16 + pgvector    |   | Redis 7               |    | External Services    |
                        | - 46 bảng (models) chuẩn hóa & 26 enums        |   | - QR động (TTL 90s)   |    | - beeknoee AI API    |
                        | - AuditLog (INSERT-only)    |   | - Rate limit / Lock   |    | - SMTP Email (PDF)   |
                        | - 8 Views v_ai_* (readonly) |   | - Token blacklist     |    | - VietQR Sandbox     |
                        +-----------------------------+   +-----------------------+    +----------------------+
```

## 2. Cấu trúc thư mục dự án

```text
server/src/
├── config/            # env.ts (validate bằng Zod), prisma.ts, redis.ts, logger.ts, swagger.ts
├── middlewares/       # auth.ts, rbac.ts, scopeGuard.ts (anti-IDOR), validate.ts, rateLimit.ts, errorHandler.ts, upload.ts (magic bytes)
├── modules/           # Tổ chức theo module (controller, service, schema, routes, test)
│   ├── auth/          # Login, Refresh rotation, Logout all, 2FA TOTP, Demo Login
│   ├── rbac/          # Roles, Permissions matrix
│   ├── audit/         # AuditLog service (append-only) & viewer
│   ├── branches/      # Chi nhánh, Phòng học, Tài sản/Thiết bị
│   ├── courses/       # Khóa học, Đề cương buổi học
│   ├── classes/       # Lớp học, Conflict Engine 3 chiều, ClassSession
│   ├── crm/           # Lead pipeline, Placement Test, Voucher, Retention
│   ├── enrollments/   # Ghi danh (lock seats), Bảo lưu/Chuyển lớp/Học bù (2 bước)
│   ├── lms/           # Attendance QR động, Materials, Assignments, QuestionBank, Exams (server timer), Grades
│   ├── certificates/  # Xét điều kiện, render PDF Playwright, public /verify/:code
│   ├── finance/       # Installments, Invoices PDF, VietQR + Webhook sandbox, Expenses, Debt
│   ├── payroll/       # Teaching logs, Bonus/Penalty, Monthly Payroll
│   ├── support/       # Notifications (Socket.IO + Email), Tickets
│   ├── reports/       # Role KPI Dashboards, ExcelJS / PDF exports
│   └── ai/            # RAG pgvector, Text-to-SQL readonly, Writing assist, Question gen, OCR, Dropout score, Forecast, Roadmap
├── jobs/              # Cron/interval warnings (quá hạn học phí, vắng >=20%, sắp hết khóa, bảo trì thiết bị)
├── utils/             # pdf.ts (Playwright browser pool), qr.ts, mailer.ts, vietqr.ts, pagination.ts
└── app.ts / server.ts

client/src/
├── app/               # Router, QueryClient, AuthProvider, SocketProvider
├── components/
│   ├── ui/            # shadcn/ui (chỉnh theo DESIGN.md)
│   ├── layout/        # PublicLayout, DashboardLayout (Sidebar + Ctrl+K), PortalMobileLayout
│   └── shared/        # DataTable, StatusBadge, ConfirmDialog, FileUpload, EmptyState, PageHeader
├── features/          # Feature-sliced khớp module backend
├── lib/               # apiClient (auto refresh interceptor), format.ts (vi-VN, tabular), permissions.ts
└── styles/            # index.css (Tailwind v4 + tokens Be Vietnam Pro)
```

## 3. Sơ đồ ERD tổng quan theo cụm bảng (Mermaid)

```mermaid
erDiagram
    Branch ||--o{ Room : has
    Room ||--o{ Asset : contains
    Asset ||--o{ AssetMaintenanceLog : logs

    Role ||--o{ RolePermission : grants
    Permission ||--o{ RolePermission : included_in
    User ||--o{ UserRole : assigned
    Role ||--o{ UserRole : has
    User ||--o{ RefreshToken : owns
    User ||--o{ AuditLog : performs

    Lead ||--o{ LeadActivity : tracks
    Lead ||--o| PlacementAttempt : takes
    Course ||--o{ LessonPlan : outlines
    Course ||--o{ Class : instantiates
    Branch ||--o{ Class : hosts
    Class ||--o{ ClassSchedule : repeats
    Class ||--o{ ClassSession : generates
    Room ||--o{ ClassSession : assigned_to

    StudentProfile ||--o{ Enrollment : joins
    Class ||--o{ Enrollment : contains
    Enrollment ||--o{ EnrollmentRequest : modifies
    ClassSession ||--o{ Attendance : records
    Enrollment ||--o{ Attendance : tracks

    ClassSession ||--o{ Material : shares
    Class ||--o{ Assignment : assigns
    Assignment ||--o{ Submission : receives
    Course ||--o{ Exam : tests
    Exam ||--o{ ExamAttempt : attempts
    Enrollment ||--o{ Grade : scores
    Enrollment ||--o| Certificate : earns

    Enrollment ||--o{ Invoice : bills
    Invoice ||--o{ InvoiceInstallment : splits
    Invoice ||--o{ Payment : settles
    Voucher ||--o{ Invoice : discounts
    Branch ||--o{ Expense : incurs
    TeacherProfile ||--o{ TeachingLog : logs
    TeacherProfile ||--o{ Payroll : receives

    User ||--o{ Notification : gets
    User ||--o{ Ticket : opens
    Ticket ||--o{ TicketMessage : threads
```

## 4. Hai Sequence Diagrams trọng tâm (dùng trực tiếp cho báo cáo)

### A. Thanh toán VietQR động & Webhook đối soát
```mermaid
sequenceDiagram
    actor HV as Học viên
    participant FE as Web/Mobile UI
    participant BE as Express API
    participant DB as PostgreSQL
    participant VQR as VietQR / Sandbox Webhook
    participant MAIL as Email + Socket.IO

    HV->>FE: Chọn đợt đóng học phí & bấm "Thanh toán VietQR"
    FE->>BE: POST /api/finance/invoices/:id/vietqr
    BE->>DB: Tạo Payment(PENDING, refCode duy nhất, expiresAt)
    BE-->>FE: Trả QR payload + refCode + số tiền chính xác
    alt Chuyển khoản thật hoặc bấm "Giả lập đối soát (Demo)"
        VQR->>BE: POST /api/finance/webhooks/vietqr (kèm HMAC signature)
    end
    BE->>DB: Transaction: kiểm tra idempotency theo refCode -> Payment=PAID -> cập nhật Installment & Invoice -> AuditLog
    BE->>MAIL: Đẩy Socket.IO notification + render PDF biên lai gửi email
    FE-->>HV: Tự đổi trạng thái sang "Đã thanh toán" tức thì
```

### B. Bảo lưu / Chuyển lớp 2 bước (DB Transaction)
```mermaid
sequenceDiagram
    actor HV as Học viên / Tư vấn
    actor GVU as Quản lý chi nhánh
    participant BE as Express API
    participant DB as PostgreSQL

    HV->>BE: POST /api/enrollments/:id/requests (TRANSFER / RESERVE)
    BE->>DB: Tạo EnrollmentRequest(SUBMITTED) + AuditLog
    GVU->>BE: PATCH /api/enrollment-requests/:reqId/review (approve step 1)
    BE->>DB: Kiểm tra Conflict Engine 3 chiều & sĩ số lớp đích -> MANAGER_REVIEWED
    GVU->>BE: PATCH /api/enrollment-requests/:reqId/approve (final step 2)
    BE->>DB: Transaction: cập nhật Enrollment cũ/mới, tính buổi còn lại, điều chỉnh công nợ/hóa đơn, ghi AuditLog (before/after JSON)
    BE-->>HV: Socket.IO + Email thông báo quyết định duyệt
```

## 5. Thiết kế bảo mật (Hardening đúng chuẩn An toàn thông tin)
* **Access / Refresh Token Rotation:** Access token JWT 15 phút (lưu memory/React context), Refresh token ngẫu nhiên 256-bit lưu `SHA-256` hash trong bảng `RefreshToken` + cookie `HttpOnly; SameSite=Lax; Secure (prod)`. Phát hiện dùng lại token cũ → thu hồi cả family (`tokenFamily`).
* **2FA TOTP:** Hỗ trợ `otplib` + QR setup cho `SUPER_ADMIN` và `ACCOUNTANT`. Backup codes lưu hash `bcrypt`.
* **Chống IDOR:** Mọi endpoint đọc/ghi tài nguyên cá nhân (`/students/:id`, `/invoices/:id`, `/attempts/:id`, `/submissions/:id`) kiểm tra `resource.ownerId === req.user.id` hoặc quyền + phạm vi chi nhánh (`branchId`).
* **Audit Log bất biến:** API chỉ có `GET /api/audit-logs`. Tốt nhất tạo thêm PostgreSQL trigger chặn `UPDATE`/`DELETE` trên bảng `AuditLog` ở tầng DB.
* **Upload an toàn:** `multer` memory/temp → `file-type` kiểm tra magic bytes thực (chỉ cho `.pdf`, `.png`, `.jpg`, `.webp`, `.mp3`, `.wav`, `.docx`, `.xlsx`) → đổi tên UUID → phục vụ với `Content-Disposition: attachment` hoặc route có kiểm tra quyền.
* **Chống gian lận thi online:** Bảng `ExamAttempt` lưu `startedAt`, `serverExpiresAt`; mọi câu trả lời nộp quá `serverExpiresAt + 10s grace` bị từ chối; log `tabSwitchCount` + `ExamProctorEvent` (`TAB_HIDDEN`, `WINDOW_BLUR`).
* **Text-to-SQL an toàn:** User DB `ai_readonly` riêng, `SET TRANSACTION READ ONLY`, `statement_timeout = 5000`, parser chặn mọi lệnh không bắt đầu bằng `SELECT` / `WITH`, ép chỉ tham chiếu danh sách 8 view `v_ai_*`, tự động chèn `LIMIT 200`.
