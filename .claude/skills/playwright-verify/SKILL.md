---
name: playwright-verify
description: Dùng Playwright cho cả 2 mục đích: kiểm thử E2E / chụp screenshot responsive (1280x720 & 375x812) và render HTML tiếng Việt thành PDF chứng chỉ (gắn QR) hoặc hóa đơn biên lai.
---

# Quy trình Playwright (Test & PDF)

## 1. Kiểm thử UI & Screenshot
* Chạy đối chiếu ở cả Desktop (`1280x720`) và Mobile (`375x812`).
* Lắng nghe `page.on('console')` và `page.on('response')`: đánh FAIL nếu có `console.error` hoặc API HTTP `>= 400` bất ngờ.
* Luôn kiểm tra kịch bản **F5 reload** để chứng minh dữ liệu đến từ PostgreSQL thật.
* Lưu screenshot vào `docs/screenshots/<module>-desktop.png` và `<module>-mobile.png` để rà soát theo `DESIGN.md`.

## 2. Xuất PDF Chứng chỉ & Biên lai
* Tái sử dụng 1 instance browser (hoặc pool nhỏ) trong `server/src/utils/pdf.ts` để tránh tốn RAM khi xuất nhiều file.
* Nhúng font `Be Vietnam Pro` local/data-URI để dấu tiếng Việt sắc nét ngay cả khi không có internet.
* Với chứng chỉ: tạo QR code (`qrcode` package dạng SVG/PNG data URL) trỏ tới `${PUBLIC_APP_URL}/verify/${verifyCode}` và lưu SHA-256 hash nội dung chứng chỉ trong bảng `Certificate`.
* Đảm bảo đóng `page` trong block `finally` để không rò rỉ bộ nhớ.
