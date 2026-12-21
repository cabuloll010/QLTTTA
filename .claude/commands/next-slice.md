Đọc `CLAUDE.md`, `TASKS.md`, và mục liên quan trong `SPEC.md` (cùng `DESIGN.md` nếu có UI).

Thực hiện tuần tự:
1. Tìm **đúng 1 mục chưa hoàn thành (`[ ]`) tiếp theo** trong `TASKS.md`.
2. In ra **kế hoạch ngắn gọn (5–10 dòng)**: file sẽ tạo/sửa, schema/API/transaction cần chú ý, và tiêu chí test.
3. Triển khai trọn vẹn lát dọc đó theo skill `vertical-slice` (Service + Transaction + Zod + RBAC/IDOR + AuditLog + Test + Swagger + UI thật nếu nằm trong task).
4. Chạy **Cổng kiểm chứng 3 bước** (`tsc --noEmit`, `npm test`, và `Playwright` nếu có UI).
5. Sửa đến khi xanh 100%, cập nhật dấu `[x]` trong `TASKS.md`, báo cáo kết quả ngắn gọn rồi nhắc tôi chạy `/commit-and-handoff` và `/clear`.

**Lưu ý:** Không tự nhảy sang lát dọc tiếp theo nếu chưa được yêu cầu.
