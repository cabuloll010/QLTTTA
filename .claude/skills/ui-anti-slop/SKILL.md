---
name: ui-anti-slop
description: Thiết kế và chỉnh sửa giao diện React/Tailwind tuân thủ DESIGN.md để tránh phong cách đại trà "mùi AI" (gradient tím, glassmorphism, emoji, bố cục rập khuôn). Dùng khi dựng hoặc review bất kỳ trang nào trong client/.
---

# Chuẩn giao diện EdTech/SaaS tiếng Việt (Anti-AI Slop)

* **Nền & Viền:** Nền trang `#F8FAFC`, bề mặt `#FFFFFF`, viền mảnh `1px solid #E2E8F0`, bo góc `rounded-lg` (card/input/table) và `rounded-md` (button). Không dùng `rounded-3xl`, `shadow-xl`, `backdrop-blur`.
* **Màu sắc:** Duy nhất màu brand chính `#1E3A8A` + nhấn học thuật `#0F766E` + 3 màu trạng thái trầm (`#15803D`, `#B45309`, `#B91C1C`). Cấm gradient tím–xanh hoặc neon.
* **Typography:** `Be Vietnam Pro` hỗ trợ tiếng Việt đầy đủ; bật `tabular-nums` cho tiền tệ, điểm, giờ học, chỉ số thống kê; mã hóa đơn/chứng chỉ/SQL dùng `JetBrains Mono`.
* **Icon & Text:** Chỉ dùng `lucide-react` (`strokeWidth={1.75}`). **Cấm dùng emoji** ở mọi nơi trong UI. Mọi label, validation, toast, empty state phải là tiếng Việt tự nhiên; định dạng `12.500.000₫` và `dd/MM/yyyy`.
* **Cấu trúc trang thực dụng:** Phân biệt rõ Landing Page (học thuật, tin cậy), Dashboard SaaS (phẳng, mật độ dữ liệu tốt, bộ lọc trên URL, `Ctrl+K`) và Mobile Portal (bottom nav, nút QR điểm danh nổi bật đầu màn hình 375px).
