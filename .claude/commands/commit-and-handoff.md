Chuẩn bị kết thúc lát dọc sạch sẽ để tôi `/clear` ngữ cảnh:

1. Chạy `git status` và `git diff --stat` (đảm bảo không dính `.env`, log, file tạm rác).
2. Xác nhận `TASKS.md` đã được tick đúng những mục thực sự PASS.
3. Viết ngắn gọn **Bản bàn giao (Hand-off <= 12 dòng)** gồm:
   - Đã hoàn thành gì
   - Các file chính vừa thêm/sửa
   - Lệnh test đã chạy & kết quả
   - Lát dọc kế tiếp nên gọi ở phiên mới
4. Đề xuất 1 lệnh `git add ... && git commit -m "..."` đúng chuẩn Conventional Commits (chỉ commit khi tôi đồng ý hoặc nếu đang trong luồng cho phép).
