# SPEC.md — Đặc tả Đồ án KTHP: Meridian English ERP

## 1. Mô tả đề tài
Xây dựng hệ thống web **quản lý trung tâm tiếng Anh đa chi nhánh (`Meridian English ERP`)** tích hợp 3 mảng liên thông trên một nền tảng duy nhất:
1. **CRM Tuyển sinh:** Từ lúc khách truy cập landing page, đăng ký tư vấn, thi xếp lớp online đến chốt ghi danh và tái đăng ký.
2. **ERP Vận hành & Tài chính:** Quản lý đa chi nhánh, phòng học, thiết bị, xếp lịch chống trùng 3 chiều, bảo lưu/chuyển lớp/học bù duyệt 2 bước, học phí trả góp, VietQR động + webhook đối soát, chấm công/lương giảng viên, thu chi & báo cáo lợi nhuận.
3. **Mini-LMS Học vụ:** Điểm danh QR động hết hạn theo buổi, kho học liệu, bài tập, ngân hàng câu hỏi & thi trực tuyến (đếm giờ phía server, ghi log chuyển tab), bảng điểm 4 kỹ năng, chứng chỉ PDF gắn mã QR xác thực công khai `/verify/:code`.

### 5 điểm ăn tiền trình diễn (bắt buộc hoàn thiện)
1. **Demo Mode 1 chạm ở trang Login:** 6 nút đăng nhập nhanh tương ứng 6 vai trò (bật qua biến `ENABLE_DEMO_LOGIN=true`).
2. **Seed data 12 tháng như trung tâm thật:** 3 chi nhánh TP.HCM (Thủ Đức, Bình Thạnh, Tân Phú), ~450 học viên, 15 giảng viên, 18 lớp, 12 tháng hóa đơn/điểm danh/Lead/bảng lương.
3. **Kịch bản Demo live trên điện thoại:** Placement Test → VietQR sandbox → Email biên lai PDF → Quét QR điểm danh động → Chứng chỉ PDF & quét `/verify/:code`.
4. **Trang Trung tâm An toàn & Giám sát (Super Admin):** Audit Log (`before/after` JSON diff), lịch sử đăng nhập/khóa tài khoản, quản lý 2FA TOTP, tab log chặn SQLi/XSS từ ModSecurity WAF.
5. **8 tính năng AI có fallback/timeout an toàn:** Dùng dữ liệu thật từ DB, validate JSON đầu ra, không bao giờ làm đứng màn hình khi demo.

---

## 2. Đối tượng sử dụng & Ma trận phân quyền (6 vai trò RBAC động)

> Phân quyền được lưu trong các bảng `Role`, `Permission`, `RolePermission` và kiểm tra ở backend bằng middleware `requirePermission()`. **Cấm hardcode `if (role === 'ADMIN')`** ở nghiệp vụ nhạy cảm.

| Vai trò (Role Code) | Phạm vi dữ liệu | Quyền chính |
| :--- | :--- | :--- |
| **Super Admin (`SUPER_ADMIN`)** | Toàn hệ thống (3 chi nhánh) | Toàn quyền, quản lý RBAC động, Audit Log, 2FA policy, cấu hình hệ thống, AI Text-to-SQL toàn chuỗi |
| **Quản lý chi nhánh / Giáo vụ (`BRANCH_MANAGER`)** | Chỉ chi nhánh được gán | Phòng học, thiết bị, khóa/lớp, xếp lịch, duyệt bảo lưu/chuyển lớp/học bù, theo dõi học vụ & cảnh báo bỏ học |
| **Tư vấn viên (`COUNSELOR`)** | Chi nhánh + Lead phụ trách | CRM Lead Pipeline, lịch hẹn test, Placement Test, voucher, ghi danh mới, chăm sóc tái đăng ký |
| **Kế toán (`ACCOUNTANT`)** | Chi nhánh được gán (hoặc toàn chuỗi) | Học phí, trả góp, hóa đơn PDF, đối soát VietQR, hoàn tiền, thu chi, chấm công & chốt bảng lương GV |
| **Giảng viên / Trợ giảng (`TEACHER`)** | Chỉ các lớp mình dạy | Lịch dạy, tạo QR điểm danh, nhật ký buổi học, học liệu, bài tập, thi online, chấm điểm 4 kỹ năng, AI chấm nháp Writing / sinh đề, xem công dạy cá nhân |
| **Học viên / Phụ huynh (`STUDENT`)** | Chỉ hồ sơ của chính mình | Lịch học, quét QR điểm danh, nộp bài, thi online, xem bảng điểm/tiến độ, đóng học phí VietQR, tải chứng chỉ QR, gửi ticket hỗ trợ |

### Quy ước mã Permission mẫu (`module.action`)
* `crm`: `view`, `create`, `update`, `assign`, `export`
* `branch`, `room`, `asset`: `view`, `manage`
* `course`, `class`, `schedule`: `view`, `manage`, `override_conflict`
* `enrollment`: `view`, `create`, `request`, `approve`
* `attendance`: `view`, `checkin`, `manage`
* `lms`: `view`, `manage_material`, `grade`, `take_exam`, `manage_exam`
* `certificate`: `view`, `issue`, `revoke`
* `finance`: `view`, `invoice_manage`, `payment_record`, `refund_approve`, `expense_manage`, `export`
* `payroll`: `view_own`, `manage`, `approve`
* `ticket`, `notification`: `view`, `create`, `resolve`, `broadcast`
* `rbac`, `audit`, `system`: `view`, `manage`
* `ai`: `chatbot`, `text_to_sql`, `writing_assist`, `question_gen`, `ocr`, `forecast`, `dropout_risk`

---

## 3. Đặc tả 22 Phân hệ chức năng

### Khối A — Tuyển sinh & CRM (5 phân hệ)
| # | Phân hệ | Nghiệp vụ & Tiêu chí nghiệm thu chính |
| :--- | :--- | :--- |
| 1 | **Trang công khai & Đặt lịch** | Giới thiệu trung tâm, 3 chi nhánh, lộ trình khóa học, lịch khai giảng sắp mở; form đăng ký tư vấn & đặt lịch test đầu vào online (validate số ĐT VN, chống spam bằng rate limit). |
| 2 | **Quản lý Lead & Pipeline** | Lưu nguồn khách (`FACEBOOK`, `GOOGLE`, `WEBSITE`, `REFERRAL`, `WALK_IN`), bảng Kanban & Table lọc theo URL (`NEW` → `CONTACTED` → `TEST_SCHEDULED` → `TESTED` → `ENROLLED` / `LOST`), gán tư vấn viên, nhật ký cuộc gọi/ghi chú. |
| 3 | **Thi xếp lớp đầu vào (Placement Test)** | Cho phép làm bài không cần tạo tài khoản đầy đủ (chỉ nhập tên + SĐT/Email), hỗ trợ câu hỏi trắc nghiệm + audio Listening, tự động chấm điểm, lưu kết quả gắn vào Lead và gọi AI gợi ý lộ trình + lớp sắp mở. |
| 4 | **Voucher, Học bổng & Combo** | Quản lý mã giảm giá (% hoặc số tiền cố định, hạn dùng, tổng lượt, chi nhánh/khóa áp dụng, đơn tối thiểu) và gói học liên khóa (combo). Validate nguyên tử trong DB transaction khi áp mã tránh vượt lượt dùng. |
| 5 | **Chăm sóc tái đăng ký (Retention)** | Tự lọc danh sách học viên sắp kết thúc khóa (<= 30 ngày hoặc <= 4 buổi còn lại) chưa đăng ký khóa tiếp theo; tạo tác vụ gọi nhắc cho tư vấn viên; thống kê tỷ lệ giữ chân. |

### Khối B — Tổ chức đào tạo & Vận hành (6 phân hệ)
| # | Phân hệ | Nghiệp vụ & Tiêu chí nghiệm thu chính |
| :--- | :--- | :--- |
| 6 | **Chi nhánh & Phòng học** | CRUD 3 chi nhánh, sơ đồ phòng học theo tầng, sức chứa, trạng thái (`ACTIVE`, `MAINTENANCE`, `INACTIVE`), lịch bảo trì phòng. |
| 7 | **Tài sản & Thiết bị** | Theo dõi máy chiếu, loa, TV, máy lạnh, bàn ghế gắn với từng phòng; tình trạng bàn giao (`GOOD`, `NEED_REPAIR`, `BROKEN`, `RETIRED`), nhật ký báo hỏng/sửa chữa và cảnh báo đến hạn bảo trì. |
| 8 | **Khóa học & Giáo trình** | Quản lý lộ trình (`COMMUNICATION`, `TOEIC`, `IELTS`, `KIDS`), cấp độ đầu vào/đầu ra, số buổi, học phí niêm yết, đề cương chi tiết theo từng buổi (`LessonPlan`). |
| 9 | **Lớp học & Xếp lịch (Conflict Engine)** | Mở lớp, gán giảng viên chính/trợ giảng/phòng, sinh lịch học định kỳ thành các `ClassSession`. **Bắt buộc kiểm tra chống trùng lịch 3 chiều** (phòng học, giảng viên/trợ giảng, học viên đang ghi danh) bên trong `prisma.$transaction`. |
| 10 | **Hồ sơ Học viên & Phụ huynh** | Hồ sơ cá nhân, thông tin phụ huynh/liên hệ khẩn cấp, trình độ hiện tại, lịch sử các lớp đã học, công nợ tổng, chứng chỉ đã đạt và trạng thái (`ACTIVE`, `RESERVED`, `GRADUATED`, `DROPPED`). |
| 11 | **Ghi danh, Bảo lưu, Chuyển lớp & Học bù** | Ghi danh mới khóa transaction kiểm tra sĩ số `maxStudents` (chống race condition khi còn 1 suất cuối). Quy trình **xin → duyệt 2 bước** (`SUBMITTED` → `MANAGER_REVIEWED` → `APPROVED` / `REJECTED`) cho bảo lưu, chuyển lớp, học bù; tự động tính lại số buổi còn lại & chênh lệch học phí, ghi `AuditLog`. |

### Khối C — Học vụ & Mini-LMS (5 phân hệ)
| # | Phân hệ | Nghiệp vụ & Tiêu chí nghiệm thu chính |
| :--- | :--- | :--- |
| 12 | **Điểm danh QR động & Nhật ký lớp** | Giảng viên mở phiên điểm danh sinh mã **QR động** (lưu Redis TTL 60–120 giây, token xoay theo chu kỳ ngắn chống chụp gửi bạn); điểm danh thủ công (`PRESENT`, `LATE`, `ABSENT`, `EXCUSED`); ghi nội dung bài giảng, bài tập về nhà và nhận xét buổi học. |
| 13 | **Học liệu & Bài tập** | Kho tài liệu (PDF, slide, audio) theo từng buổi học; giao bài có hạn nộp; học viên nộp file/text (kiểm tra magic bytes); giảng viên chấm điểm + nhận xét inline + trạng thái nộp trễ. |
| 14 | **Ngân hàng câu hỏi & Thi trực tuyến** | Phân loại theo kỹ năng (`LISTENING`, `READING`, `WRITING`, `SPEAKING`, `GRAMMAR`, `VOCAB`), độ khó & cấp độ; hỗ trợ file audio Listening; tổ chức thi giữa/cuối khóa, **đảo câu hỏi & đáp án**, **đếm giờ phía server** (cấm tin đồng hồ client), tự động nộp bài khi hết giờ, ghi **log chuyển tab / rời màn hình**. |
| 15 | **Bảng điểm 4 kỹ năng & Đánh giá định kỳ** | Nhập và tự tính tổng điểm theo trọng số (Nghe – Nói – Đọc – Viết, giữa kỳ, cuối kỳ, chuyên cần), biểu đồ tiến bộ cá nhân qua từng kỳ và nhận xét định kỳ gửi phụ huynh/học viên. |
| 16 | **Chứng nhận hoàn thành khóa** | Tự xét điều kiện tốt nghiệp (chuyên cần >= 80% và điểm TB >= chuẩn khóa); render **Chứng chỉ PDF đẹp chuẩn tiếng Việt bằng Playwright** gắn mã tra cứu duy nhất + **QR code** trỏ công khai tới **`/verify/:code`** (hỗ trợ thu hồi chứng chỉ nếu cấp nhầm). |

### Khối D — Tài chính, Nhân sự & Quản trị (6 phân hệ)
| # | Phân hệ | Nghiệp vụ & Tiêu chí nghiệm thu chính |
| :--- | :--- | :--- |
| 17 | **Học phí, Trả góp & Hóa đơn** | Tính học phí sau voucher/combo, chia nhiều đợt đóng (Installment Plan), tự lập hóa đơn & xuất **PDF phiếu thu/hóa đơn**, in và gửi email đính kèm PDF cho học viên/phụ huynh. |
| 18 | **Thanh toán, VietQR & Công nợ** | Ghi nhận tiền mặt/chuyển khoản; sinh mã **VietQR động** kèm mã tham chiếu duy nhất và endpoint webhook đối soát (kèm **nút giả lập webhook sandbox** cho demo); tự động cập nhật trạng thái đợt đóng/hóa đơn; theo dõi công nợ quá hạn & duyệt hoàn tiền. |
| 19 | **Nhân sự, Chấm công & Tính lương** | Hồ sơ giảng viên/trợ giảng (chứng chỉ, đơn giá giờ, lịch rảnh), ghi nhận giờ dạy thực tế (dạy chính, dạy thay, trợ giảng) từ `ClassSession`, cộng thưởng/phạt và chốt bảng lương tháng theo chi nhánh (khóa sau khi duyệt). |
| 20 | **Thu chi & Kế toán** | Theo dõi doanh thu thực thu vs. công nợ phải thu, chi phí vận hành (lương, mặt bằng, điện nước, marketing, sửa thiết bị) và báo cáo lợi nhuận ròng theo chi nhánh và theo khóa học. |
| 21 | **Thông báo Realtime & Ticket hỗ trợ** | Đẩy thông báo tức thì qua **Socket.IO** (lịch học, nhắc học phí, điểm thi, duyệt bảo lưu, cảnh báo bỏ học) + gửi **Email tự động**; hệ thống ticket phản hồi/khiếu nại (`OPEN` → `IN_PROGRESS` → `RESOLVED` → `CLOSED`). |
| 22 | **Tài khoản, RBAC, Audit Log & Dashboard** | Đăng ký/đăng nhập/quên mật khẩu, bật/tắt **2FA TOTP**, quản trị ma trận quyền RBAC động, **Audit Log bất biến**, Dashboard KPI riêng theo từng vai trò (6 dashboard/góc nhìn) và xuất **Excel (`ExcelJS`) / PDF**. |

---

## 4. 12 Chức năng nâng cao
1. Thời khóa biểu trực quan tuần/tháng (lọc chi nhánh/phòng/GV) + sơ đồ phòng học theo tầng.
2. Điểm danh bằng **QR động tự hết hạn** qua Redis.
3. Engine **cảnh báo tự động đa điều kiện** (sắp hết khóa, vắng >= 20%, học phí sắp/quá hạn, lớp thiếu sĩ số, thiết bị đến hạn bảo trì).
4. Trang tuyển sinh công khai & thi xếp lớp online không cần tạo tài khoản trước.
5. Thanh toán **VietQR động** + webhook đối soát sandbox (demo ổn định không cần chuyển khoản thật).
6. Chứng chỉ PDF điện tử gắn **QR tra cứu công khai `/verify/:code`** + trạng thái hợp lệ/thu hồi.
7. Thi trực tuyến chống gian lận cơ bản (server timer, trộn đề/đáp án, log chuyển tab/blur).
8. Thông báo **Socket.IO realtime** + **Email tự động** đính kèm biên lai PDF.
9. Xuất báo cáo **Excel (`ExcelJS`)** & **PDF** (danh sách lớp, bảng điểm, bảng lương, công nợ, doanh thu).
10. **Audit Log bất biến (`INSERT`-only)** lưu người thực hiện, IP, User-Agent và JSON diff `before/after`.
11. Bảo mật chuẩn sản xuất: JWT Access + Refresh xoay vòng (`HttpOnly`), 2FA TOTP, chống IDOR, rate limit, khóa tài khoản tạm, kiểm tra magic bytes upload.
12. Responsive chuẩn cho **3 giao diện**: Landing Page công khai, Mobile Portal (375px) và SaaS Dashboard (1280px+).

---

## 5. 8 Năng lực AI chạy thật (qua `beeknoee` + `pgvector`)

| # | Năng lực AI | Nguồn dữ liệu thật | Ràng buộc an toàn & Fallback |
| :--- | :--- | :--- | :--- |
| 1 | **Chatbot RAG** | Bảng `KnowledgeDocument` (`pgvector`) gồm khóa học, học phí, lịch khai giảng, nội quy bảo lưu | Chỉ trả lời từ đoạn tài liệu truy xuất được; nêu rõ khi không tìm thấy thông tin |
| 2 | **Trợ lý AI (Text-to-SQL)** | 8 SQL Views chỉ đọc `v_ai_*` qua user `ai_readonly` | Chỉ cho `SELECT`, chặn từ khóa nguy hiểm, timeout 5s, ép `LIMIT <= 200`, trả bảng + gợi ý biểu đồ |
| 3 | **AI Chấm nháp Writing** | Bài nộp Writing của học viên | Trả JSON nghiêm ngặt validate bằng Zod (4 tiêu chí: Task Response, Coherence, Vocabulary, Grammar + sửa lỗi cụ thể); ở trạng thái *Nháp* chờ GV duyệt |
| 4 | **OCR biên lai / điểm danh giấy** | Ảnh upload (kiểm tra magic bytes) | Gọi vision model qua `beeknoee`, trả JSON điền sẵn vào form để kế toán/giáo vụ kiểm tra lại trước khi lưu |
| 5 | **AI Sinh câu hỏi & đề ôn** | Chủ đề/đoạn văn + trình độ do GV nhập | Sinh câu hỏi + đáp án + giải thích vào `QuestionBank` ở trạng thái `DRAFT`, GV duyệt mới dùng được |
| 6 | **AI Gợi ý lộ trình đầu vào** | Điểm 4 kỹ năng từ Placement Test + khóa/lớp đang mở | Ánh xạ đúng ID khóa/lớp có thật trong DB, tránh bịa lịch khai giảng |
| 7 | **Phát hiện bất thường / Nguy cơ bỏ học** | Điểm danh + bài nộp trễ + biến động điểm thật | Kết hợp công thức chấm điểm rủi ro (deterministic 0–100) + AI viết giải thích hành động can thiệp |
| 8 | **Dự báo doanh thu & lấp đầy (Forecast)** | Chuỗi 12 tháng `Payment`, `Class`, `Lead` | Tính toán baseline thống kê ở backend trước, AI giải thích xu hướng & đề xuất số lớp cần mở |

### 8 câu hỏi mẫu demo cho Trợ lý AI (Text-to-SQL)
1. Tháng này còn những học viên nào quá hạn đóng học phí và tổng công nợ là bao nhiêu?
2. Lớp nào có tỷ lệ chuyên cần dưới 75% hoặc tỷ lệ lấp đầy dưới 50% trong 2 tuần qua?
3. Có bao nhiêu học viên sắp kết thúc khóa trong 30 ngày tới mà chưa đăng ký học tiếp?
4. Danh sách học viên có nguy cơ bỏ học cao (vắng liên tiếp và điểm giảm mạnh)?
5. Doanh thu thực thu, chi phí lương và lợi nhuận ròng theo từng chi nhánh trong 6 tháng gần nhất?
6. Tỷ lệ chuyển đổi từ Lead sang Ghi danh của từng tư vấn viên trong quý này là bao nhiêu?
7. Giảng viên nào có số giờ dạy tăng đột biến hoặc còn bảng công tháng này chưa chốt?
8. Khóa học nào đang có tỷ lệ học viên không đạt chuẩn đầu ra cao nhất?
