# seed-plan.md — Đặc tả dữ liệu mẫu 12 tháng (`server/prisma/seed.ts`)

> Script `seed.ts` phải **idempotent** (chạy lặp lại không nhân đôi bản ghi, dùng `upsert` hoặc check seed marker) và dùng tên Việt Nam tự nhiên (cấm `Lorem ipsum`, `John Doe`).

## 1. 6 tài khoản Demo Mode cố định (mật khẩu chung lấy từ `DEMO_PASSWORD` trong `.env`, ví dụ `Meridian@2026`)
| Vai trò | Email đăng nhập | Chi nhánh |
| :--- | :--- | :--- |
| `SUPER_ADMIN` | `admin@meridian.edu.vn` | Toàn chuỗi (Thủ Đức mặc định) |
| `BRANCH_MANAGER` | `quanly.thuduc@meridian.edu.vn` | Cơ sở 1 – Thủ Đức |
| `COUNSELOR` | `tuvan.binhthanh@meridian.edu.vn` | Cơ sở 2 – Bình Thạnh |
| `ACCOUNTANT` | `ketoan@meridian.edu.vn` | Toàn chuỗi |
| `TEACHER` | `gv.minhthu@meridian.edu.vn` | Cơ sở 1 – Thủ Đức |
| `STUDENT` | `hv.minhanh@meridian.edu.vn` | Cơ sở 1 – Thủ Đức |

## 2. Quy mô dữ liệu 12 tháng (từ tháng 01/2026 đến tháng 12/2026)
* **Chi nhánh (3):**
  * `CS1-TD`: *Cơ sở 1 – Thủ Đức* (8 phòng, 3 tầng, ~25 thiết bị)
  * `CS2-BT`: *Cơ sở 2 – Bình Thạnh* (6 phòng, 2 tầng, ~18 thiết bị)
  * `CS3-TP`: *Cơ sở 3 – Tân Phú* (6 phòng, 2 tầng, ~18 thiết bị)
* **Khóa học (8):** Giao tiếp A1/A2, Giao tiếp B1/B2, TOEIC 550+, TOEIC 750+, IELTS Foundation, IELTS 6.5+, Tiếng Anh Thiếu nhi, Business English. (Mỗi khóa có 6–12 `LessonPlan`).
* **Giảng viên (15):** 12 GV Việt Nam + 3 GV bản ngữ (`David Miller`, `Hannah Clarke`, `Mark Evans`), đơn giá giờ 250.000₫–650.000₫.
* **Học viên (450):** Phân bổ đều 3 chi nhánh (~150 HV/CS), đầy đủ thông tin phụ huynh cho học viên < 18 tuổi.
* **Lớp học (18):** Trộn trạng thái `OPEN`, `ONGOING`, `COMPLETED` (gồm ít nhất 1 lớp sắp kết thúc trong 25 ngày tới để demo Retention & AI!).
* **CRM Leads (120):** Rải đủ 6 trạng thái Kanban + lịch sử gọi/ghi chú + 15 lượt Placement Test.
* **Voucher (6):** 2 mã %, 2 mã tiền mặt, 1 combo liên khóa, 1 mã đã hết hạn.
* **Hóa đơn & Thanh toán (12 tháng):** Tạo cả `PAID`, `PARTIAL` (trả góp 2–3 đợt), `OVERDUE` (để demo cảnh báo công nợ & AI Text-to-SQL), `UNPAID`.
* **Điểm danh & Bảng điểm:** Rải 12 tháng; cài chủ đích **~15 học viên có nguy cơ bỏ học cao** (vắng >= 3 buổi liên tiếp + điểm giảm mạnh) để demo Dropout Risk Scoring & AI!
* **Chứng chỉ (12):** Cấp sẵn 10 chứng chỉ `VALID` và 2 `REVOKED` để demo `/verify/:code`.
* **Chi phí & Bảng lương:** 12 tháng chi phí (mặt bằng, điện nước, marketing, sửa thiết bị) + bảng lương GV (10 tháng đã chốt, tháng hiện tại còn vài bảng `DRAFT` để demo AI hỏi bảng công chưa chốt).
* **Tài liệu RAG (`KnowledgeDocument`):** 15 tài liệu tiếng Việt thật (nội quy học vụ, chính sách bảo lưu/hoàn phí, bảng học phí 8 khóa, lịch khai giảng 3 chi nhánh, FAQ).
* **Audit Logs & Tickets:** 40 Audit Log mẫu (`before/after` JSON) + 20 Ticket hỗ trợ các trạng thái.
