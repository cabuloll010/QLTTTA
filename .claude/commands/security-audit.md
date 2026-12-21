Đóng vai kỹ sư bảo mật rà soát toàn bộ mã nguồn hiện tại trong `server/` và `client/` theo skill `security-hardening`:

1. **Auth & Session:** mật khẩu `bcrypt`, Access/Refresh rotation (`HttpOnly`), kiểm tra token reuse, 2FA TOTP, khóa tạm khi sai mật khẩu, không leak secret/hash trong JSON response.
2. **RBAC & Anti-IDOR:** mọi route có `requirePermission()` đúng module, không bỏ quên route admin/export/delete, kiểm tra ownership hoặc `branchId` cho dữ liệu cá nhân/chi nhánh.
3. **Injection & Input:** quét tìm `$queryRawUnsafe`, `$executeRawUnsafe`, nối chuỗi SQL, `dangerouslySetInnerHTML`, thiếu Zod validation.
4. **File Upload:** kiểm tra giới hạn dung lượng, magic bytes (`file-type`), đổi tên UUID, header tải về an toàn.
5. **Audit Log & AI Text-to-SQL:** không có route sửa/xóa `AuditLog`, AI SQL chỉ dùng `ai_readonly` + whitelist 8 view `v_ai_*` + `LIMIT <= 200` + timeout.
6. **Secrets & Headers:** quét chuỗi key/password hardcoded, cấu hình Helmet, CORS, rate limit.

Xuất báo cáo theo mức độ (`CRITICAL`, `HIGH`, `MEDIUM`, `LOW`) kèm file:dòng cụ thể và đề xuất sửa ngay các mục `CRITICAL`/`HIGH`.
