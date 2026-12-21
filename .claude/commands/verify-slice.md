Thực hiện kiểm chứng đầy đủ cho thay đổi hiện tại (chưa sửa sang tính năng mới):

1. `cd server && npx tsc --noEmit` (kiểm tra 0 lỗi TypeScript).
2. `cd client && npx tsc --noEmit && npm run build` (kiểm tra 0 lỗi TS + build production sạch).
3. `cd server && npm test` (đảm bảo toàn bộ unit/integration test pass).
4. Nếu có giao diện thay đổi: chạy script Playwright kiểm tra các trang liên quan ở `1280x720` và `375x812`:
   - `console.error === 0`
   - không có response HTTP `>= 400` bất thường
   - F5 giữ nguyên dữ liệu từ DB thật (không mất vì mock state)
   - chụp screenshot vào `docs/screenshots/` và kiểm tra nhanh theo `DESIGN.md`.
5. Báo cáo bảng PASS/FAIL ngắn gọn từng hạng mục và tự sửa ngay nếu có mục FAIL.
