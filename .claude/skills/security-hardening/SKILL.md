---
name: security-hardening
description: Kiểm tra và cài đặt các chốt bảo mật chuẩn An toàn thông tin cho backend/frontend (JWT Refresh rotation, 2FA TOTP, RBAC + anti-IDOR, magic bytes upload, AuditLog bất biến, rate limit, Text-to-SQL readonly).
---

# Checklist Bảo mật thực chiến

1. **Auth:** `bcrypt` cost >= 10; Access JWT ngắn hạn (15m) + Refresh token 256-bit lưu hash SHA-256 trong DB và cookie `HttpOnly; SameSite=Lax; Secure (prod)`; xoay vòng và thu hồi cả family nếu phát hiện token reuse; khóa tạm khi đăng nhập sai 5 lần.
2. **RBAC + IDOR:** Không bao giờ chỉ check trên frontend. Kiểm tra `requirePermission()` **và** kiểm tra `branchId` / `studentId` / `teacherId` sở hữu bản ghi trước khi trả hoặc sửa dữ liệu.
3. **Database & Raw Query:** Dùng Prisma query chuẩn; tuyệt đối cấm `$queryRawUnsafe`. Audit Log có DB trigger chặn `UPDATE/DELETE`.
4. **Upload:** Kiểm tra kích thước tối đa, allowlist MIME, **magic bytes** bằng `file-type`, lưu tên UUID ngoài thư mục web root hoặc trả qua route có auth + `X-Content-Type-Options: nosniff`.
5. **Exam Anti-cheat:** Không tin timestamp từ client; so sánh `serverExpiresAt`; đảo câu hỏi và đáp án theo seed gắn với `attemptId`.
6. **HTTP Hardening:** `helmet()`, CORS allowlist theo `CORS_ORIGIN`, `express-rate-limit` riêng cho `/auth/*`, `/placement-test/*`, `/ai/*`, ẩn stack trace ở production.
7. **Secrets & Demo Mode:** Toàn bộ secret nằm trong `.env`; nút đăng nhập nhanh 1 chạm bị khóa hẳn nếu `ENABLE_DEMO_LOGIN !== 'true'`.
