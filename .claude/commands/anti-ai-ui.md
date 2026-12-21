Rà soát `client/src/` theo `DESIGN.md` và skill `ui-anti-slop`:

1. Quét tìm gradient tím/xanh (`purple`, `violet`, `from-indigo`), `glassmorphism` (`backdrop-blur`), `shadow-xl`/`shadow-2xl`, `rounded-3xl` trên card/bảng.
2. Quét tìm ký tự emoji còn sót trong UI (sidebar, header, button, KPI, toast, empty state).
3. Kiểm tra font `Be Vietnam Pro` nạp đúng tiếng Việt và `tabular-nums` áp dụng cho tiền tệ, điểm số, số lượng, bảng.
4. Quét tìm dữ liệu giả (`Lorem ipsum`, `John Doe`, mock array chưa nối API, tiền tệ sai định dạng `₫`).
5. Kiểm tra đầy đủ 4 trạng thái (loading skeleton, empty state, error state + retry, responsive `375px` & `1280px`).

Liệt kê vị trí cần sửa và tiến hành chỉnh gọn trực tiếp, sau đó build + chụp screenshot xác nhận.
