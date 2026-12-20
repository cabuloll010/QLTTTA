# DEMO_SCRIPT.md — Kịch bản Demo Live (3–5 phút)

> Mục tiêu: Trình diễn **một mạch liền** từ khách vãng lai → học viên đóng tiền → đi học → nhận chứng chỉ → ban giám đốc xem AI & bảo mật. Không mở code lằng nhằng.

## Chuẩn bị trước giờ bảo vệ (10 phút)
1. Mở sẵn `http://localhost:5173` trên laptop (chạy Docker Compose local, không cần tên miền hay deploy online).
2. Nếu muốn quét QR bằng điện thoại thì nối chung Wi-Fi với laptop và mở `http://<IP-LAN-laptop>:5173` (hoặc mở 2 tab trên laptop để demo).
3. Kiểm tra `ENABLE_DEMO_LOGIN=true` và hộp thư email nhận biên lai thử đã đăng nhập sẵn trên tab bên cạnh.
4. Bật 1 tab sẵn trang `Trung tâm An toàn & Giám sát` (hoặc tail log ModSecurity WAF).

## Kịch bản 5 chặng

### Chặng 1 — Tuyển sinh & Placement Test (45 giây)
* Mở Landing Page `/` (chỉ ra 3 chi nhánh TP.HCM, lộ trình, lịch khai giảng).
* Vào `/placement-test`, làm nhanh 3–5 câu → nhận điểm + **AI gợi ý lộ trình và lớp phù hợp** (có thật trong DB).

### Chặng 2 — Đóng học phí VietQR & Email biên lai (45 giây)
* Chuyển sang màn hình Login, bấm nút **1 chạm: Học viên** (hoặc Tư vấn viên chốt ghi danh).
* Mở hóa đơn → bấm **Thanh toán VietQR** → hiện QR động kèm mã tham chiếu duy nhất.
* Bấm **Giả lập đối soát webhook (Sandbox)** → trạng thái nhảy sang **Đã thanh toán** ngay lập tức qua Socket.IO → mở tab email thấy **biên lai PDF** vừa bay về.

### Chặng 3 — Lớp học, QR điểm danh & Thi online (45 giây)
* Mở 1 tab **Giảng viên** (1 chạm) → mở buổi học hôm nay → bật **QR điểm danh động** (nhấn mạnh đếm ngược tự xoay mã mỗi 60s chống chụp gửi bạn).
* Dùng điện thoại quét trực tiếp (hoặc tab Học viên bấm check-in) → sĩ số cập nhật tức thì.
* Mở nhanh màn hình **Thi online** (chỉ ra đồng hồ phía server & cảnh báo chuyển tab) và **AI Chấm nháp Writing** trả rubric 4 tiêu chí.

### Chặng 4 — Chứng chỉ PDF & Xác thực QR công khai (30 giây)
* Xuất **Chứng chỉ PDF** cho 1 học viên đã đạt chuẩn.
* Mời thầy cô lấy điện thoại quét mã QR trên màn hình → mở thẳng trang **`/verify/:code`** hiển thị trạng thái **HỢP LỆ** (hoặc thử thu hồi để thấy đổi sang **ĐÃ THU HỒI**).

### Chặng 5 — Trợ lý AI Text-to-SQL & Bảo mật An toàn thông tin (60 giây)
* Bấm nút **1 chạm: Super Admin**.
* Mở **Trợ lý AI**, bấm 1–2 câu hỏi mẫu (*"Tháng này còn những học viên nào quá hạn đóng học phí?"*, *"Doanh thu thực thu và lợi nhuận ròng 6 tháng theo chi nhánh?"*) → hiện bảng số liệu thật + biểu đồ (nhắc ngắn gọn: chạy qua SQL View `v_ai_*` chỉ đọc `SELECT`).
* Mở **Trung tâm An toàn & Giám sát**: show Audit Log `before/after` JSON diff vừa phát sinh lúc duyệt bảo lưu/thanh toán, trạng thái **2FA TOTP**, và (tùy chọn) gửi 1 request SQLi thử vào URL để show **ModSecurity WAF** chặn `403`.

## Dự phòng khi AI chậm hoặc mất mạng
* Nếu `bee-tok/` phản hồi hơi trễ (> 7s): giữ bình tĩnh trình bày ý nghĩa kiến trúc/bảo mật trong lúc chờ, hoặc trước giờ bảo vệ chuyển tạm model trong `.env` sang **`deepseek/deepseek-v4.1-flash-1214`** (125 tok/s, trễ ~1.2s) để demo siêu mượt!
* Nếu mạng hội trường chập chờn: chuyển ngay sang tab `localhost:5173` chạy Docker Compose local (mọi luồng chính, QR, PDF, DB đều hoạt động đầy đủ).
