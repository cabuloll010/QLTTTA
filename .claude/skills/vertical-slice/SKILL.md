---
name: vertical-slice
description: Triển khai 1 lát dọc hoàn chỉnh từ Prisma/DB Transaction đến API (Zod, RBAC, IDOR, AuditLog, Swagger), test tự động và UI React thật. Dùng khi xây dựng bất kỳ phân hệ nào trong TASKS.md.
---

# Quy trình triển khai Vertical Slice

1. **Đọc ngữ cảnh tối thiểu:** Chỉ đọc mục liên quan trong `SPEC.md`, model liên quan trong `server/prisma/schema.prisma`, và pattern của module tương tự đã có.
2. **Thiết kế contract trước:** Khai báo Zod schema (input/query/params) + kiểu API response chuẩn `{ success, data, meta }` hoặc `{ success: false, error }`.
3. **Service & Transaction:** Đặt toàn bộ business logic trong `*.service.ts`. Mọi thao tác ghi >= 2 bảng hoặc liên quan *sĩ số lớp, lịch học, voucher, học phí, công nợ, chuyển lớp, bảo lưu, lương* **bắt buộc** bọc trong `prisma.$transaction`.
4. **Phân quyền kép:** Route luôn gắn `requireAuth` + `requirePermission('module.action')` + kiểm tra scope chi nhánh/chủ sở hữu (anti-IDOR).
5. **Audit Log:** Thao tác nhạy cảm luôn gọi `auditService.record(tx, { actorId, action, entity, entityId, before, after, req })` ngay trong cùng transaction.
6. **Swagger & Test:** Thêm JSDoc OpenAPI ngắn gọn và viết `*.test.ts` (happy path + validation lỗi + `403` RBAC/IDOR + edge case nghiệp vụ).
7. **Frontend thật:** Tạo API hook `TanStack Query`, form `React Hook Form + Zod`, bảng `TanStack Table` (filter trên URL), đủ 4 trạng thái (skeleton/empty/error/data), tuân thủ `DESIGN.md`.
8. **Verify:** Chạy `tsc --noEmit` (2 đầu), `npm test`, và kiểm tra UI bằng Playwright trước khi tick `[x]` trong `TASKS.md`.
