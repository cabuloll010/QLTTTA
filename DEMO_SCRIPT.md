# DEMO_SCRIPT.md — Kịch bản Demo Live (3–5 phút)

> Mục tiêu: Trình diễn một mạch từ khách vãng lai → học viên đóng học phí → đi học → nhận chứng chỉ → ban giám đốc xem AI & bảo mật. Mọi bước dưới đây đã được đối chiếu với code đang chạy; phần nào chưa có trong code được ghi rõ ở mục "Ngoài phạm vi demo".

## Chuẩn bị trước giờ bảo vệ (10 phút)

1. Chạy hệ thống:
   * **Dev (khuyến nghị khi trình bày):** `cd server && npm run dev` và `cd client && npm run dev` (cổng 4000 và 5173).
   * **Docker prod:** `docker compose --profile prod up -d --build` rồi mở `http://localhost:5173`. Profile prod tắt đăng nhập demo, nên dùng tài khoản thật trong `LOCAL_ACCOUNTS.md` (file local, không commit).
2. Điện thoại cùng Wi-Fi với laptop: mở `http://<IP-LAN-laptop>:5173` (lấy IP bằng `hostname -I`). Dev server đã lắng nghe `0.0.0.0` qua Vite; nếu không truy cập được, chạy `npm run dev -- --host` trong `client/`.
3. Hoặc dùng Cloudflare Tunnel (dự phòng khi Wi-Fi hội trường chặn LAN): `cloudflared tunnel --url http://localhost:5173` và mở URL `trycloudflare.com` vừa cấp trên điện thoại. Thêm URL đó vào `CORS_ORIGIN` và `PUBLIC_APP_URL` trong `.env` rồi khởi động lại server.
4. Chuẩn bị sẵn 2 tab: tab đã đăng nhập SUPER_ADMIN ở `/admin/security`, và tab hộp thư nhận biên lai.

## Kịch bản 5 chặng

### Chặng 1 — Tuyển sinh & Placement Test (45 giây)
* Mở Landing Page `/`: chỉ ra các chi nhánh, khóa học đang tuyển và form đăng ký tư vấn.
* Mở `/placement-test`, nhập họ tên và số điện thoại, bấm **Bắt đầu làm bài**, trả lời vài câu rồi **Nộp bài** → xem điểm theo kỹ năng và trình độ gợi ý.
* Nhấn mạnh: kết quả được chấm trên server và lưu thành Lead.

### Chặng 2 — Học phí VietQR & Biên lai (45 giây)
* Đăng nhập tài khoản kế toán hoặc SUPER_ADMIN, mở `/finance`.
* Chọn hóa đơn chưa thanh toán → bấm **Thanh toán VietQR** → hiện mã QR và mã tham chiếu duy nhất (số tiền khớp đúng khoản còn nợ).
* Bấm **Giả lập đối soát (Sandbox)** → trạng thái cập nhật qua Socket.IO; biên lai PDF được gửi qua email (cần cấu hình SMTP; nếu chưa có, nói rõ đây là bước phụ thuộc cấu hình và chỉ cho xem PDF trong hệ thống).

### Chặng 3 — Lớp học, điểm danh QR & Thi online (45 giây)
* Đăng nhập tài khoản giảng viên, mở `/erp/attendance`, chọn buổi học → bấm **Mở / xoay QR**. Mã có hiệu lực **90 giây** (hiển thị giờ hết hạn); bấm lại để xoay mã.
* Học viên mở `/portal/attendance`, dán buổi học và token → **Xác nhận điểm danh**. Quay lại màn giảng viên thấy số đã điểm danh cập nhật.
* Mở `/erp/exams`: giải thích đồng hồ tính phía server và ghi nhận sự kiện chuyển tab.
* Mở `/erp/lms` để chỉ **AI chấm nháp** bài viết: trả rubric 4 tiêu chí, trạng thái nháp chờ giảng viên duyệt, không tự đổi điểm.

### Chặng 4 — Chứng chỉ PDF & Xác thực QR công khai (30 giây)
* Mở `/erp/certificates`, chọn học viên đủ điều kiện → **Cấp chứng chỉ** → tải PDF có mã QR.
* Mở `/verify/<mã>` (không cần đăng nhập) → hiển thị trạng thái hợp lệ.
* Bấm **Thu hồi** → tải lại trang xác thực để thấy trạng thái đã thu hồi.

### Chặng 5 — Trợ lý AI Text-to-SQL & An toàn thông tin (60 giây)
* Đăng nhập SUPER_ADMIN, mở `/ai`, bấm một trong các câu mẫu:
  * "Tháng này còn những học viên nào quá hạn đóng học phí và tổng công nợ là bao nhiêu?"
  * "Doanh thu, chi phí lương và lợi nhuận ròng theo từng chi nhánh trong 6 tháng gần nhất?"
  → bảng số liệu và biểu đồ gợi ý. Nhắc ngắn: truy vấn chỉ chạy qua role đọc `ai_readonly` trên các view `v_ai_*`, transaction READ ONLY, timeout 5 giây.
* Mở `/admin/security`: chỉ Audit Log với JSON `before/after` và quản lý phiên đăng nhập.
* Trang này tập trung vào Audit Log và phiên đăng nhập; không trình bày trạng thái 2FA ở đây.

## Ngoài phạm vi demo (không trình diễn, không hứa)

* **Đăng nhập 1 chạm theo vai trò:** app chưa có. Dùng form email/mật khẩu với tài khoản trong `LOCAL_ACCOUNTS.md`.
* **Đồng hồ đếm ngược QR 60 giây:** app dùng TTL 90 giây và chỉ hiển thị giờ hết hạn, không có đồng hồ đếm ngược.
* **ModSecurity WAF chặn 403:** thư mục `infra/modsecurity/` hiện rỗng, chưa có WAF thật. Nếu hỏi, trả lời rằng bảo mật ở tầng ứng dụng gồm RBAC/IDOR, rate limit, header bảo mật, và kiểm tra magic bytes upload.
* **Kiểm thử trên điện thoại thật qua bản live:** chưa có deploy live; diễn tập được thực hiện qua LAN hoặc Cloudflare Tunnel như mục Chuẩn bị.

## Dự phòng khi AI chậm hoặc mất mạng

* Nếu phản hồi AI chậm hơn ~7 giây: nói về kiến trúc (AI chỉ đề xuất nháp, người duyệt quyết định) trong lúc chờ. Có thể đổi `AI_MODEL_DEFAULT` trong `.env` sang model nhanh hơn trước giờ bảo vệ.
* Nếu AI không cấu hình hoặc lỗi: hệ thống trả về thông báo fallback thân thiện; không đóng bước này.
* Nếu mạng hội trường chập chờn: dùng `http://localhost:5173` trên laptop; Docker prod chạy đầy đủ DB, Redis, PDF và QR, không phụ thuộc internet.
