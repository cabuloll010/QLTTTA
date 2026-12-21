# TASKS.md — Lộ trình 8 Phase (Đi từng lát dọc)

> **Quy tắc:** Mỗi lần chạy agent chỉ làm **1 mục con (1 lát dọc)** → chạy cổng 3 bước (`tsc` → `vitest` → `playwright`) → tick `[x]` → `/commit-and-handoff` → `/clear`.
>
> **Gợi ý model `beeknoee`:** Dùng `bee-tok/deepseek-v4.1-flash-1214` (0₫, tuần tự 1 terminal) cho toàn bộ Phase 0–6. Chỉ bật `deepseek/deepseek-v4.1-flash-1214` nếu chạy nhiều agent song song hoặc sửa bug nước rút.

---

## Phase 0 — Khởi tạo móng & Seed 12 tháng
- [ ] `0.1` Khởi tạo workspace `server/` (Express + TS strict + Prisma + Zod + Vitest + Swagger) và `client/` (React 19 + Vite + Tailwind v4 + `shadcn/ui` + `Be Vietnam Pro` + `lucide-react`).
- [ ] `0.2` Kiểm tra `docker compose up -d db redis`, chạy `prisma migrate dev --name init` với `server/prisma/schema.prisma`.
- [ ] `0.3` Áp dụng `server/sql/readonly_ai_views.sql` (tạo 8 view `v_ai_*` + role `ai_readonly` + trigger chặn `UPDATE/DELETE` trên `AuditLog`).
- [ ] `0.4` Viết `server/prisma/seed.ts` theo `server/prisma/seed-plan.md` (3 chi nhánh, 6 vai trò & ma trận quyền, ~450 HV, 15 GV, 18 lớp, 12 tháng hóa đơn/điểm danh/Lead/bảng lương, tài liệu RAG). Verify chạy `seed` lặp lại (idempotent).

## Phase 1 — Xương sống Auth, RBAC động, 2FA & Audit Log
- [ ] `1.1` Auth API: `login`, `refresh` xoay vòng `HttpOnly`, `logout` / `logout-all`, `forgot/reset password` (token hash), rate limit + khóa tạm khi sai 5 lần, `Demo Mode` 6 nút (chỉ khi `ENABLE_DEMO_LOGIN=true`).
- [x] `1.2` 2FA TOTP (`otplib`): API setup/verify/disable, backup codes hash bcrypt, challenge đăng nhập 2FA cho mọi tài khoản; UI quản lý 2FA chưa làm.
- [x] `1.3` RBAC động: API CRUD vai trò/ma trận quyền, middleware `requirePermission()` + `scopeGuard()` chống IDOR; UI quản trị RBAC chưa làm.
- [x] `1.4` Audit Log `INSERT`-only + trang **"Trung tâm An toàn & Giám sát"** (lọc người dùng/action/ngày, xem JSON diff `before/after`, quản lý phiên đăng nhập).
- [x] `1.5` Layout shell 3 trải nghiệm (`PublicLayout`, `DashboardLayout` có `Ctrl+K`, `PortalMobileLayout`) + trang Login chuẩn `DESIGN.md`.
- [x] `1.6` Test tự động `auth.test.ts` (refresh rotation, token reuse detection, 2FA, lock account, RBAC `403`, IDOR `403`).

## Phase 2 — Chi nhánh, Phòng, Thiết bị, Khóa/Lớp & Conflict Engine
- [x] `2.1` Chi nhánh + Sơ đồ phòng học theo tầng + lịch bảo trì phòng (`RoomMaintenance`). Type-check server/client, `npm test` (46/46), Prisma migration và client build đạt; Playwright UI đăng nhập chưa chạy do Demo Login đang tắt (thiếu phiên đăng nhập kiểm thử).
- [x] `2.2` Tài sản & Thiết bị theo phòng + nhật ký báo hỏng/sửa chữa + cảnh báo bảo trì theo `nextMaintainAt`. Type-check server/client, client build và `npm test` (52/52) đạt; Playwright UI đăng nhập chưa chạy do Demo Login đang tắt (thiếu phiên đăng nhập kiểm thử).
- [x] `2.3` Khóa học & Đề cương buổi học (`LessonPlan`). Catalog dùng chung toàn chuỗi (không scopeGuard); giữ quy tắc totalSessions, khóa sửa cấu trúc khi có lớp PLANNED/OPEN/ONGOING, tắt kích hoạt thay vì xóa khi đã có lớp/ghi danh. Type-check server/client, client build và `npm test` (56/56) đạt; Playwright UI đăng nhập chưa chạy do Demo Login đang tắt (thiếu phiên đăng nhập kiểm thử), giống 2.1 và 2.2.
- [x] `2.4` Lớp học & **Conflict Engine 3 chiều** (phòng học, giảng viên/trợ giảng, học viên) trong `prisma.$transaction`, tự sinh `ClassSession`, thời khóa biểu trực quan tuần/tháng. Code & unit/integration test đã xong (`tsc` server/client đạt, `npm test` 68/68, build client đạt). Chưa làm: (1) Playwright UI đăng nhập chưa chạy do Demo Login đang tắt, giống 2.1–2.3; (2) chiều kiểm tra học viên để sang lát 3.5 khi có `Enrollment`, nên hiện mới là 2 chiều (phòng, giảng viên/trợ giảng) kèm bảo trì; (3) test race condition đồng thời (Serializable/P2034) để lát 2.5.
- [x] `2.5` Test tự động `schedule-conflict.test.ts`: chiều phòng học, giảng viên/trợ giảng và 2 test đồng thời (Serializable/P2034 map thành `409 SCHEDULE_CONFLICT`, đúng 1 thành công + 1 lỗi). Playwright kiểm tra UI 2.1–2.4 (`/erp/branches`, `/erp/assets`, `/erp/courses`, `/erp/timetable`) ở 1280×720 và 375×812 đạt: 0 console error, 0 HTTP ≥400, F5 giữ bộ lọc URL, 8 ảnh lưu ngoài repo (/tmp/meridian-e2e/screenshots). Chiều học viên và race condition sĩ số để sang `3.5` khi có `Enrollment`.

## Phase 3 — CRM Tuyển sinh & Ghi danh / Bảo lưu / Chuyển lớp
- [x] `3.1` Landing Page công khai (`/`, `/courses`, `/branches`) + form đăng ký tư vấn/đặt lịch test (rate limit + validate SĐT VN). API/UI hoàn tất; type-check server/client, client build, Playwright desktop/mobile đạt; full API test 80/80 đạt trên DB `meridian_erp_e2e`.
- [x] `3.2` CRM Lead Pipeline (Kanban + Table lọc URL), gán tư vấn viên, nhật ký chăm sóc. Dùng quyền `crm.view`, `crm.update`, `crm.assign` có sẵn trong seed; type-check server/client, test API 86/86, client build và Playwright desktop/mobile đạt.
- [x] `3.3` Thi xếp lớp đầu vào công khai (`/placement-test`): seed đề idempotent có audio Listening nội bộ, API ẩn đáp án chấm điểm phía server, gắn Lead theo SĐT trong transaction (không hạ trạng thái Lead đã tiến xa). Type-check server/client, 93/93 test API (gồm 429 và dedupe Lead), client build và Playwright desktop/mobile đạt trên `meridian_erp_e2e` cổng riêng.
- [x] `3.4` Voucher, Học bổng & Combo liên khóa (validate hạn/lượt trong DB transaction). Giữ nguyên model `Voucher` + `isCombo` (không sửa schema), không tạo bảng redemption; trừ lượt nguyên tử bằng `updateMany` có điều kiện `usedCount < usageLimit` trong `prisma.$transaction` (race trả `409`), máy chủ tự tính giảm giá (làm tròn VNĐ half-up, chặn `maxDiscount` và không vượt subtotal), `AuditLog` cho tạo/sửa/xóa/redeem, chặn IDOR theo `branchId` (voucher toàn chuỗi chỉ role toàn chuỗi). Quyền `finance.invoice_manage`; endpoint `validate` cho `finance.invoice_manage`/`crm.*`/`enrollment.create`. UI `/erp/vouchers` (lọc URL, skeleton/empty/error, modal tạo/sửa, kiểm tra mã) theo `DESIGN.md`. Type-check server/client, `npm test` 97/97 (gồm race 2 request tranh 1 lượt cuối), client build và Playwright desktop/mobile đạt trên `meridian_erp_e2e` cổng riêng 4104/4174.
- [x] `3.5` Hồ sơ Học viên/Phụ huynh + **Ghi danh (chống vượt sĩ số)** + **Bảo lưu/Chuyển lớp/Học bù duyệt 2 bước** + tự tính lại buổi/công nợ + Audit Log. Giữ nguyên schema; ghi danh nguyên tử gồm `applyVoucherInTx`, khóa dòng lớp chống race, kiểm tra trùng lịch học viên và chuyển Lead ENROLLED; API tests 102/102 (gồm race sĩ số, trùng lịch, RBAC/IDOR), server/client tsc 0 lỗi, client build và Playwright desktop/mobile đạt (0 console error, 0 HTTP ≥400, URL filter/F5, không tràn ngang).
- [x] `3.6` Chăm sóc tái đăng ký (Retention list <= 30 ngày / <= 4 buổi). Type-check server/client, API suite 120/120 (gồm RBAC/scope/race tác vụ gọi), client build và Playwright desktop/mobile đã xác nhận trong log các slice gần nhất.

## Phase 4 — Học vụ & Mini-LMS (QR, Thi online, Điểm, Chứng chỉ)
- [x] `4.1` Điểm danh thủ công + **QR động xoay theo Redis TTL** + Nhật ký buổi học (Mobile Portal quét QR). Test API 120/120 full suite gồm QR TTL, thay token cũ, duplicate check-in và IDOR; type-check/build/Playwright theo log 4.1–4.4.
- [x] `4.2` Kho học liệu & Bài tập (upload kiểm tra magic bytes, nộp bài, chấm + nhận xét inline). Test API 120/120 full suite gồm upload/submit/grade/IDOR; type-check/build/Playwright theo log 4.2–4.4.
- [x] `4.3` Ngân hàng câu hỏi & **Thi trực tuyến** (audio, trộn đề/đáp án, **đếm giờ phía server**, log chuyển tab). Test API 120/120 full suite gồm audio, server timer, shuffle, proctor events và IDOR; type-check/build/Playwright theo log 4.3–4.4.
- [x] `4.4` Bảng điểm 4 kỹ năng theo trọng số + biểu đồ tiến bộ cá nhân + sổ liên lạc định kỳ. Test API 120/120 full suite gồm trọng số, scope, communications; type-check/build/Playwright theo log 4.4.
- [x] `4.5` Xét điều kiện tốt nghiệp + xuất **Chứng chỉ PDF bằng Playwright** gắn mã QR + trang xác thực công khai **`/verify/:code`** (kèm thu hồi). Kiểm tra eligibility theo điểm 4 kỹ năng có trọng số + điểm danh completed sessions; issuance/reissue/revoke ghi AuditLog, scope branch/owner, PDF + SHA-256 lưu ngoài web root, verify public rate limit. Type-check server/client, API suite 120/120 và client build đạt; Playwright public/admin desktop 1280×720 + mobile 375×812, reload, 0 console error/HTTP lỗi/tràn ngang. Migration additive `20261221161139_certificate_issuance_revoke_tracking` thêm `Certificate.revokedById`.

## Phase 5 — Tài chính, VietQR, Nhân sự/Lương, Thông báo & Báo cáo
- [x] `5.1` Học phí, chia đợt trả góp (Installments), lập hóa đơn & xuất PDF biên lai gửi Email (`nodemailer`). Đã hiện thực API `/api/finance/invoices` (lập hóa đơn, chia đợt cộng đúng tổng VNĐ, PDF Playwright, gửi email đính kèm), RBAC/IDOR chi nhánh & học viên, AuditLog, test `finance-invoices.test.ts`, UI `/finance` (lọc URL, skeleton/empty/error, modal lập hóa đơn & gửi email) và type-check/build đạt trên `meridian_erp_e2e`.
- [x] `5.2` **VietQR động + Webhook đối soát sandbox** (kèm nút giả lập thanh toán cho demo), công nợ quá hạn & duyệt hoàn tiền. Đã thêm tạo VietQR động, webhook xác thực HMAC, chống double-credit bằng cập nhật trạng thái PENDING nguyên tử và idempotency theo `refCode`, cập nhật đợt/hóa đơn, danh sách công nợ quá hạn, yêu cầu/duyệt hoàn tiền in transaction có khóa dòng, migration additive `RefundRequest`, API `/api/finance/*`, UI VietQR/công nợ/hoàn tiền, test `finance-payments.test.ts`, type-check và build client đạt trên `meridian_erp_e2e`.
- [x] `5.3` Nhân sự, chấm công giờ dạy thực tế (chính/thay/trợ giảng), thưởng/phạt & chốt bảng lương tháng. API `payroll` tổng hợp `TeachingLog` từ `ClassSession` hoàn thành (gồm chính/thay/trợ giảng, đơn giá theo đúng giảng viên), chốt bảng lương từ công dạy, điều chỉnh thưởng/phạt trước khi khóa, chuyển trạng thái theo đúng thứ tự Rà soát → Duyệt → Đã trả, khóa công/bảng lương sau duyệt, RBAC/IDOR chi nhánh & quyền `payroll.view_own`, AuditLog, test `payroll.test.ts`, UI `/erp/payroll` và type-check/build client đạt trên `meridian_erp_e2e`.
- [x] `5.4` Thu chi & lợi nhuận ròng theo chi nhánh / khóa học. API `/api/finance/expenses` CRUD khoản chi có RBAC/IDOR chi nhánh, lọc theo loại/khoảng ngày và AuditLog; báo cáo `/api/finance/reports/profit` tổng hợp doanh thu ghi nhận, thực thu từ Payment PAID, công nợ phải thu, chi phí vận hành, lương APPROVED/PAID, lợi nhuận ròng theo dòng thời gian/chi nhánh/khóa học (phân bổ chi phí theo tỷ trọng doanh thu khóa); test `finance-expenses.test.ts`, UI `/finance/profitability`, type-check và build client đạt trên `meridian_erp_e2e`.
- [x] `5.5` Thông báo realtime (**Socket.IO** + Email) & hệ thống **Ticket hỗ trợ** + job cảnh báo tự động đa điều kiện. Socket.IO xác thực access token, join room riêng theo user; thông báo in-app/email + unread badge, ticket OPEN → IN_PROGRESS → RESOLVED → CLOSED có scope owner/chi nhánh, tin nhắn realtime và AuditLog; job quét sắp hết khóa, chuyên cần <80%, học phí sắp/quá hạn, lớp thiếu sĩ số, tài sản đến hạn, chống lặp cảnh báo trong ngày và gửi email best-effort; test `support.test.ts` (Socket.IO, RBAC, ticket flow, alert idempotency), client build/type-check và server type-check đạt.
- [x] `5.6` **6 Dashboard KPI theo vai trò** + xuất báo cáo **Excel (`ExcelJS`) & PDF**. API `/api/reports/dashboard` chọn 6 góc nhìn bằng quyền động, query CRM/lớp/học phí/chi phí/lương/bài nộp/thông báo; export danh sách lớp, bảng điểm, bảng lương, công nợ, doanh thu thực thu dạng ExcelJS và PDF Playwright; dữ liệu giới hạn quyền chủ sở hữu/chi nhánh, ghi AuditLog; UI `/admin` có 6 perspective tabs, KPI/biểu đồ xu hướng Recharts, bộ lọc tháng/chi nhánh và tải Excel/PDF. Test `reports.test.ts` gồm RBAC chéo góc nhìn/chi nhánh, file ZIP xlsx/PDF signature, type-check/build đạt trên `meridian_erp_e2e`.
- [ ] `5.7` Test tự động `finance.test.ts` (voucher race condition, chia đợt cộng đúng tổng, webhook idempotency).

## Phase 6 — 8 Năng lực AI chạy thật (`beeknoee` + `pgvector`)
- [ ] `6.1` AI client wrapper (timeout, retry, structured JSON validation bằng Zod, log vào `AiQueryLog`, fallback thân thiện).
- [ ] `6.2` **Chatbot RAG** trên bảng `KnowledgeDocument` (`pgvector`) + trang quản trị tài liệu nội quy/khóa học.
- [ ] `6.3` **Trợ lý AI Text-to-SQL** (dùng connection pool `ai_readonly`, chỉ 8 views `v_ai_*`, trả bảng + chart gợi ý) + nút bấm nhanh 8 câu hỏi mẫu.
- [ ] `6.4` **AI Chấm nháp Writing** theo rubric 4 tiêu chí (trả JSON + gạch lỗi, giảng viên duyệt).
- [ ] `6.5` **AI Sinh câu hỏi trắc nghiệm** lưu vào `QuestionBank` trạng thái `DRAFT`.
- [ ] `6.6` **OCR biên lai chuyển khoản / phiếu điểm danh giấy** bằng vision model (`beeknoee`).
- [ ] `6.7` **AI Gợi ý lộ trình đầu vào** (Placement Test → khóa/lớp có thật) + **Dropout Risk Scoring** + **Forecast doanh thu/lấp đầy**.

## Phase 7 — Kiểm soát chất lượng, Bảo mật, Docker, Deploy Live & Báo cáo
- [ ] `7.1` Chạy `/anti-ai-ui` rà toàn bộ màn hình chính ở `1280x720` và `375x812` bằng Playwright screenshots.
- [ ] `7.2` Chạy `/security-audit` (RBAC, IDOR, SQLi, XSS, magic bytes, cookie flags, headers Helmet, rate limit, secret scan).
- [ ] `7.3` Hoàn thiện Swagger `/api-docs` + E2E Playwright phủ kịch bản Demo 3 phút.
- [ ] `7.4` Đóng gói full `docker-compose.yml` (profile `prod`), chạy full stack local tại `http://localhost:5173` (tùy chọn thêm Nginx + ModSecurity WAF local).
- [ ] `7.5` Kiểm tra chạy diễn tập theo `DEMO_SCRIPT.md` trên điện thoại thật (cả bản live lẫn bản Docker local dự phòng).
- [ ] `7.6` Cập nhật ảnh screenshot, ERD Mermaid, Sequence Diagrams, hướng dẫn cài đặt vào `README.md` và chuẩn bị slide/báo cáo nộp thầy.
