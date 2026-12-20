# CLAUDE.md — Luật thép dự án Meridian English ERP

> Đọc kỹ file này trước **mọi** tác vụ. Vi phạm bất kỳ quy tắc nào dưới đây = task **CHƯA ĐẠT**.

## 1. Bối cảnh & Mục tiêu
* **Dự án:** Hệ thống web Quản lý Trung tâm Tiếng Anh đa chi nhánh (**Meridian English ERP**): CRM Tuyển sinh + ERP Vận hành/Tài chính + Mini-LMS Học vụ.
* **Quy mô:** 22 phân hệ · 6 vai trò RBAC động · PostgreSQL 16 (`pgvector`) + Prisma · 8 tính năng AI chạy thật.
* **Người làm:** Làm solo cùng AI Agent (giảng viên không hỏi sâu code từng dòng, chấm cực nặng ở **quy mô, độ hoàn thiện, UX không "mùi AI", nghiệp vụ liên thông không bug, bảo mật, AI chạy dữ liệu thật và demo live**).
* **Tài liệu nguồn chân lý (Source of Truth):**
  * Nghiệp vụ & quyền: `SPEC.md`
  * Giao diện & dữ liệu mẫu: `DESIGN.md`
  * Kiến trúc, ERD & bảo mật: `ARCHITECTURE.md`
  * Lộ trình & tiến độ: `TASKS.md`
  * Schema DB: `server/prisma/schema.prisma`

## 2. Tech Stack cố định (KHÔNG tự ý thay đổi)
* **Backend (`server/`):** Node.js + Express + TypeScript (strict) + Prisma ORM + PostgreSQL 16 (`pgvector`) + Redis 7 + Zod + Socket.IO + `bcrypt` + `jsonwebtoken` + `otplib` + `file-type` + `exceljs` + `nodemailer` + Swagger (`swagger-ui-express`) + OpenAI SDK (trỏ `beeknoee`).
* **Frontend (`client/`):** React 19 + TypeScript (strict) + Vite + Tailwind CSS v4 + `shadcn/ui` + TanStack Query v5 + TanStack Table v8 + React Hook Form + Zod + Recharts + `lucide-react` + Socket.IO Client.
* **PDF & E2E:** Playwright (dùng cả render HTML → PDF chứng chỉ/biên lai tiếng Việt lẫn kiểm thử E2E + chụp ảnh màn hình).
* **CẤM** tự ý cài thêm framework lớn (Next.js, NestJS, Redux Toolkit, MUI, Ant Design, MongoDB, SQL Server) hoặc đổi ORM khi chưa hỏi người dùng.

## 3. Quy tắc làm việc theo Lát Dọc (Vertical Slice)
Mỗi lần chỉ triển khai **1 lát dọc hoàn chỉnh** trong `TASKS.md`:
1. Kiểm tra `schema.prisma` (chỉ sửa nếu thực sự thiếu cột/quan hệ và báo rõ trước khi migrate).
2. Viết **Service Layer** (DB Transaction cho mọi nghiệp vụ ghi nhiều bảng hoặc liên quan tiền/chỗ ngồi/lịch học).
3. Viết **Zod validator + Controller + Route + Middleware RBAC & kiểm tra quyền sở hữu (anti-IDOR)** + cập nhật **Swagger JSDoc**.
4. Viết **Audit Log** (`INSERT`-only) cho mọi thao tác nhạy cảm (sửa điểm, duyệt bảo lưu/chuyển lớp, hủy/hoàn hóa đơn, đổi quyền, chốt lương, đăng nhập bất thường).
5. Viết **test tự động** (`vitest` / `supertest`) bao phủ happy path + lỗi validation + chặn `403` RBAC/IDOR.
6. Nối **UI thật** ở `client/` (tuân thủ `DESIGN.md`, không dùng mock JSON fallback, có loading skeleton, empty state, error toast, giữ bộ lọc trên URL, kiểm tra F5 không mất trạng thái).
7. Chạy đủ **Cổng kiểm chứng 3 bước** rồi mới được đánh dấu `[x]` trong `TASKS.md`.

## 4. Cổng kiểm chứng 3 bước (bắt buộc trước khi báo XONG)
1. **Type-check:** `cd server && npx tsc --noEmit` và `cd client && npx tsc --noEmit` → **0 lỗi**.
2. **Test API & nghiệp vụ:** `cd server && npm test` → **100% pass** (đặc biệt test phân quyền, IDOR, chống trùng lịch, chia đợt học phí).
3. **UI & Runtime:** Với task có UI, chạy kiểm tra bằng **Playwright** (mở trang, kiểm tra `console.error === 0`, kiểm tra `network >= 400` ngoài case lỗi chủ đích, reload F5, chụp ảnh ở `1280x720` và `375x812` để rà `DESIGN.md`).

## 5. Luật bảo mật bắt buộc (không thương lượng)
* **Mật khẩu:** Hash bằng `bcrypt` (cost >= 10). Không bao giờ trả `passwordHash`, `totpSecret`, token nội bộ trong API response.
* **Xác thực:** Access Token (15m) + Refresh Token xoay vòng lưu `HttpOnly; SameSite=Lax; Secure (prod)` cookie và lưu hash token trong bảng `RefreshToken` (hỗ trợ revoke toàn thiết bị). Tài khoản `SUPER_ADMIN` và `ACCOUNTANT` hỗ trợ 2FA TOTP (`otplib`).
* **Phân quyền kép:** Kiểm tra **RBAC động** (`requirePermission('module.action')`) **VÀ** kiểm tra **quyền sở hữu / phạm vi chi nhánh** (`checkScopeOrOwner`) trên backend. Không bao giờ chỉ ẩn nút ở frontend.
* **Anti-Injection:** Dùng Prisma parameterized query 100%. Tuyệt đối cấm nối chuỗi SQL (`$queryRawUnsafe`).
* **File Upload:** Kiểm tra cả giới hạn dung lượng, allowlist MIME, **magic bytes** bằng `file-type`, đổi tên file bằng UUID và không lưu thực thi được.
* **Audit Log:** Bảng `AuditLog` chỉ cho phép `INSERT` + `SELECT` (cấm tạo endpoint `PUT/PATCH/DELETE` AuditLog), luôn ghi `beforeJson`, `afterJson`, `ipAddress`, `userAgent`.
* **AI Text-to-SQL:** Chỉ kết nối qua PostgreSQL role `ai_readonly` (chỉ có quyền `SELECT` trên 8 views `v_ai_*` trong `server/sql/readonly_ai_views.sql`). Validate AST/regex chặn tuyệt đối `;`, `--`, `/*`, `INSERT/UPDATE/DELETE/DROP/ALTER/COPY/pg_`, ép `LIMIT <= 200` và timeout `5s`.
* **Demo Mode:** Các nút đăng nhập nhanh 1 chạm trên trang Login chỉ bật khi `ENABLE_DEMO_LOGIN=true` và gắn nhãn rõ ràng là môi trường trình diễn đồ án.

## 6. Chuẩn định dạng API Response
* **Thành công:**
  ```json
  { "success": true, "data": {}, "meta": { "page": 1, "limit": 20, "total": 120 } }
  ```
* **Thất bại:**
  ```json
  { "success": false, "error": { "code": "VALIDATION_ERROR", "message": "Thông báo tiếng Việt rõ ràng", "details": [] } }
  ```
* Mọi lỗi server bắt qua global error middleware; **không** trả stack trace khi `NODE_ENV=production`.

## 7. Danh sách CẤM tuyệt đối
* Cấm dùng `any` bừa bãi hoặc `// @ts-ignore` để né lỗi type.
* Cấm để lại mock data cứng / `localStorage` giả lập DB trong code production.
* Cấm dùng gradient tím–xanh, neon, glassmorphism, `rounded-3xl` tràn lan hoặc **bất kỳ emoji nào trong UI** (tuân thủ `DESIGN.md`).
* Cấm chèn tên Tây giả lập (`John Doe`, `Lorem ipsum`); 100% tiếng Việt tự nhiên.
* Cấm hardcode API key, mật khẩu, hoặc commit file `.env`.
* Cấm sửa hàng loạt nhiều phân hệ cùng lúc trong 1 phiên; xong 1 lát dọc → báo kết quả ngắn gọn → đề xuất `/commit-and-handoff` và `/clear`.

## 8. Quy ước Git & Ghi chú làm việc
* Commit ngắn gọn theo chuẩn Conventional Commits: `feat(crm): ...`, `fix(schedule): ...`, `sec(auth): ...`, `test(finance): ...`, `docs: ...`.
* Khi gặp lỗi không rõ nguyên nhân: đọc stack trace, lập **2–3 giả thuyết**, thêm log/test nhỏ kiểm chứng trước khi sửa (cấm đoán mò sửa tràn lan).
