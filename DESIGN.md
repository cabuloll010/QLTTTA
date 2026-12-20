# DESIGN.md — Hệ thống thiết kế chống "Giao diện AI"

> Nguyên tắc số 1: Nhìn vào phải thấy giống **một sản phẩm EdTech/SaaS thực thụ do designer Việt Nam làm**, không phải template tím–neon do AI sinh ra.

## 1. Tính cách 3 giao diện (KHÔNG bê 1 layout cho cả 3)
1. **Landing Page công khai (`/`, `/courses`, `/placement-test`, `/verify/:code`):** Sáng, ấm áp, học thuật & đáng tin cậy (tham chiếu cảm giác ILA / British Council / Land-book). Banner sạch, lộ trình khóa học rõ, lịch khai giảng dạng bảng gọn, form đặt lịch test nổi bật.
2. **Dashboard nhân sự (`/admin/*`, `/crm/*`, `/erp/*`, `/finance/*`):** Phẳng, sắc nét, mật độ thông tin vừa phải để làm việc nhanh (tham chiếu Linear / Stripe Dashboard / `shadcn/ui`). Sidebar mảnh cố định 240px, topbar gọn có `Ctrl+K` Command Palette, bộ lọc đồng bộ trên URL.
3. **Mobile Portal học viên & giảng viên (`/portal/*`, ưu tiên 375px):** Tối ưu ngón tay cái, bottom navigation 4–5 mục, thẻ buổi học hôm nay đặt trên cùng, nút **Quét QR điểm danh** / **Mở QR điểm danh** nổi bật ngay đầu trang.

## 2. Bảng màu (tỷ lệ 60–30–10)
| Vai trò | Mã màu | Sử dụng |
| :--- | :--- | :--- |
| **Nền trang (60%)** | `#F8FAFC` (Slate 50) | Nền chính Dashboard & Portal |
| **Bề mặt (30%)** | `#FFFFFF` | Card, bảng dữ liệu, modal, sidebar |
| **Viền mảnh** | `#E2E8F0` (Slate 200) | Mọi khung, bảng, divider (`1px solid`) |
| **Chữ chính** | `#0F172A` (Slate 900) | Tiêu đề, số liệu, nội dung chính |
| **Chữ phụ** | `#475569` (Slate 600) | Label, mô tả, metadata, header bảng |
| **Màu thương hiệu (10%)** | `#1E3A8A` (Indigo/Navy học thuật) | Primary button, active nav, link chính, chart series #1 |
| **Màu nhấn phụ (tiết chế)** | `#0F766E` (Teal trầm) | Badge học vụ tích cực, chart series #2, Landing CTA phụ |
| **Trạng thái Success** | `#15803D` / nền `#F0FDF4` | Đã thanh toán, Có mặt, Hợp lệ, Đã duyệt |
| **Trạng thái Warning** | `#B45309` / nền `#FFFBEB` | Sắp hết hạn, Muộn, Đang chờ duyệt |
| **Trạng thái Danger** | `#B91C1C` / nền `#FEF2F2` | Quá hạn, Vắng không phép, Nguy cơ bỏ học cao, Thu hồi |

**CẤM:**
* Gradient tím–xanh dương (`from-purple-* to-blue-*`, `from-indigo-* to-violet-*`).
* Viền phát sáng neon, đổ bóng mềm lớn (`shadow-xl`, `shadow-2xl`), hiệu ứng `glassmorphism` (`backdrop-blur`).
* Tô màu nền sặc sỡ cả card KPI (KPI chỉ dùng nền trắng + viền `#E2E8F0`, nếu cần nhấn thì 1 thanh mảnh hoặc badge trạng thái nhỏ).

## 3. Typography (tiếng Việt chuẩn dấu)
* **Font chính:** `Be Vietnam Pro` (nạp từ Google Fonts hoặc self-host `@fontsource/be-vietnam-pro` với đầy đủ subset `vietnamese`).
* **Font monospace (mã chứng chỉ, hóa đơn, SQL, mã QR):** `JetBrains Mono`.
* **Số liệu, tiền tệ, thời lượng, bảng điểm:** **BẮT BUỘC bật `tabular-nums`** (`font-variant-numeric: tabular-nums`) để các cột số thẳng hàng.
* **Thang chữ:**
  * Page title: `20px–24px`, `font-semibold` (600), tracking `-0.02em`
  * Section title: `16px`, `font-semibold` (600)
  * Body / Table cell: `13px–14px`, `font-normal` (400), line-height `1.5`
  * Metadata / Badge: `11px–12px`, `font-medium` (500)

## 4. Hình khối, Khoảng cách & Icon
* **Border radius:** `rounded-lg` (`8px`) cho card/modal/input/table wrapper; `rounded-md` (`6px`) cho button; `rounded-full` **chỉ** cho avatar hoặc status dot/pill nhỏ. **Cấm `rounded-3xl`** trên bảng và card nội bộ.
* **Shadow:** Gần như phẳng — chỉ dùng `shadow-xs` hoặc `border` mảnh `#E2E8F0`; `shadow-md` chỉ dành cho dropdown/popover/modal.
* **Icon:** Chỉ dùng **`lucide-react`** nét mảnh đồng nhất (`strokeWidth={1.75}`).
* **CẤM TUYỆT ĐỐI EMOJI** trong sidebar, tiêu đề, button, thẻ KPI, empty state, toast và bảng dữ liệu.

## 5. Bố cục bảng dữ liệu & Trạng thái UI
* Không nhồi 4 thẻ KPI to tướng bằng nhau trên mọi trang một cách máy móc — đặt **chỉ số quan trọng nhất cạnh biểu đồ chính hoặc bảng cần hành động ngay**.
* Mỗi bảng dùng `TanStack Table v8`: header nền `#F8FAFC`, dính trên cùng khi cuộn (`sticky`), có ô tìm kiếm + lọc (đồng bộ query URL), phân trang server-side, sắp xếp cột.
* **Bắt buộc đủ 4 trạng thái** ở mọi màn hình gọi API:
  1. Loading skeleton đúng hình dáng bảng/card (không spinner trắng xóa toàn trang).
  2. Empty state có icon `lucide-react` đơn sắc, 1 dòng giải thích và nút hành động chính (vd: *"Tạo lớp học đầu tiên"*).
  3. Error state tiếng Việt dễ hiểu + nút *"Thử lại"*.
  4. Responsive mượt tại `1280px` và `375px` (bảng dài bọc cuộn ngang hoặc chuyển thẻ trên mobile).

## 6. Quy tắc ngôn ngữ & dữ liệu mẫu (100% Việt Nam thực tế)
* **Tiền tệ:** `12.500.000₫` (`Intl.NumberFormat('vi-VN')`).
* **Ngày giờ:** `dd/MM/yyyy` và `HH:mm` (múi giờ `Asia/Ho_Chi_Minh`).
* **Tên chi nhánh mẫu:** *Cơ sở 1 – Thủ Đức*, *Cơ sở 2 – Bình Thạnh*, *Cơ sở 3 – Tân Phú*.
* **Tên học viên / giảng viên:** Tự nhiên Việt Nam (*Nguyễn Minh Anh, Trần Quốc Huy, Lê Hoàng Yến, Phạm Đức Khải…* và có thể 2–3 GV bản ngữ thực tế như *David Miller*). **Cấm `John Doe`, `Test User 1`, `Lorem ipsum`.**
