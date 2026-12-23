# Meridian English ERP — Hệ thống Quản lý Trung tâm Tiếng Anh Đa chi nhánh

**Đồ án Kết thúc Học phần (KTHP) — Lập trình Web**  
- **Sinh viên thực hiện:** Nguyễn Chánh Thuận  
- **MSSV:** 25807700071 | **Lớp:** 25DATA1 (Khóa 2025–2029) | **Trường:** Đại học HUTECH  
- **Định hướng kiến trúc:** All-in-One (CRM Tuyển sinh + ERP Vận hành/Tài chính + Mini-LMS Học vụ)  
- **Môi trường chạy:** Local (`http://localhost:5173` & `http://localhost:4000`, Docker Compose)

## 1. Quy mô dự án

| Thành phần | Quy mô |
| :--- | :--- |
| **Phân hệ chức năng** | 22 phân hệ chia 4 khối (CRM · Đào tạo/Vận hành · Học vụ/Mini-LMS · Tài chính/Nhân sự/Quản trị) |
| **Vai trò & Phân quyền** | 6 vai trò qua RBAC động (`SUPER_ADMIN`, `BRANCH_MANAGER`, `COUNSELOR`, `ACCOUNTANT`, `TEACHER`, `STUDENT`) |
| **Cơ sở dữ liệu** | PostgreSQL 16 (pgvector) + Prisma ORM (46 bảng chuẩn hóa, 26 enums, Audit Log bất biến `INSERT-only`, 8 SQL Views chỉ đọc cho AI) |
| **Tích hợp AI** | 8 năng lực AI chạy qua API tương thích OpenAI |
| **Kiểm thử & Tài liệu** | Vitest + Supertest (Auth, RBAC/IDOR, Conflict Engine, Học phí), Playwright (E2E + PDF chứng chỉ/hóa đơn), Swagger `/api-docs` |

## 2. Công nghệ cốt lõi

- **Frontend (`client/`):** React 19, TypeScript, Vite, Tailwind CSS v4, shadcn/ui, TanStack Query v5, TanStack Table v8, React Hook Form + Zod, Recharts, lucide-react, Socket.IO Client, font Be Vietnam Pro.
- **Backend (`server/`):** Node.js 22+, Express, TypeScript, Prisma ORM, Zod, Socket.IO, bcrypt, jsonwebtoken (Access + Refresh Cookie HttpOnly xoay vòng), otplib (2FA TOTP), file-type (kiểm tra magic bytes upload), exceljs, swagger-ui-express, nodemailer, OpenAI SDK.
- **Database & Cache:** PostgreSQL 16 + pgvector, Redis 7 (rate limit, blacklist token, phiên QR động).
- **PDF & E2E:** Playwright (xuất chứng chỉ PDF gắn mã QR xác thực công khai `/verify/:code`, xuất biên lai học phí tiếng Việt, kiểm thử E2E & chụp ảnh giao diện).
- **Hạ tầng:** Docker Compose local (PostgreSQL 16 + Redis 7 + Nginx/ModSecurity WAF tùy chọn).

## 3. Cấu trúc dự án

```text
meridian-english-erp/
├── README.md                  # Tài liệu tổng quan & hướng dẫn khởi động
├── SPEC.md                    # Đặc tả nghiệp vụ 22 phân hệ, 6 vai trò, 8 AI
├── DESIGN.md                  # Quy tắc giao diện & trải nghiệm người dùng
├── ARCHITECTURE.md            # Kiến trúc hệ thống, ERD Mermaid, Sequence, Bảo mật
├── DEMO_SCRIPT.md             # Kịch bản thuyết trình demo
├── docker-compose.yml         # PostgreSQL 16 (pgvector) + Redis 7 + app profiles
├── .env.example               # Mẫu biến môi trường (copy thành .env)
├── .gitignore
├── client/                    # React 19 + Vite + Tailwind v4
├── server/
│   ├── prisma/
│   │   ├── schema.prisma      # Schema đầy đủ 46 bảng + pgvector
│   │   └── seed.ts            # Dữ liệu mẫu 12 tháng (3 chi nhánh, ~450 HV)
│   └── sql/
│       └── readonly_ai_views.sql  # 8 SQL Views chỉ đọc + role ai_readonly cho Text-to-SQL
├── docs/                      # Tài liệu báo cáo, ERD, Swagger, ảnh screenshot Playwright
└── infra/                     # Cấu hình Nginx & ModSecurity WAF local tùy chọn
```

## 4. Hướng dẫn khởi động (Môi trường dev local)

```bash
# 1. Vào thư mục dự án và tạo file .env từ mẫu
cd meridian-english-erp
cp .env.example .env
# Mở .env để cấu hình DATABASE_URL, REDIS_URL, JWT secret, DEMO_PASSWORD và API AI (nếu dùng)

# 2. Bật PostgreSQL 16 (pgvector) + Redis 7
docker compose up -d db redis
docker compose ps

# 3. Cài đặt và chạy Backend (cổng 4000)
cd server && npm install && npx prisma migrate deploy && npm run dev

# 4. Cài đặt và chạy Frontend (cổng 5173) — mở terminal riêng
cd client && npm install && npm run dev
```

## 5. Tài khoản mẫu (Demo)

Mật khẩu dùng chung ở môi trường local/demo: **`ChangeMe@2026`** (cấu hình qua `DEMO_PASSWORD` trong `.env`).

| Vai trò | Email | Phạm vi |
| :--- | :--- | :--- |
| `SUPER_ADMIN` | `admin@meridian.edu.vn` | Toàn chuỗi (mặc định Thủ Đức) |
| `BRANCH_MANAGER` | `quanly.thuduc@meridian.edu.vn` | Cơ sở 1 – Thủ Đức |
| `COUNSELOR` | `tuvan.binhthanh@meridian.edu.vn` | Cơ sở 2 – Bình Thạnh |
| `ACCOUNTANT` | `ketoan@meridian.edu.vn` | Toàn chuỗi |
| `TEACHER` | `gv.minhthu@meridian.edu.vn` | Cơ sở 1 – Thủ Đức |
| `STUDENT` | `hv.minhanh@meridian.edu.vn` | Cơ sở 1 – Thủ Đức |

> **Lưu ý bảo mật:** Khi triển khai production, hãy đổi `DEMO_PASSWORD` và tắt đăng nhập demo (`ENABLE_DEMO_LOGIN=false`, `VITE_ENABLE_DEMO_LOGIN=false`).

## 6. Chạy full stack bằng Docker (profile `prod`)

```bash
# Chuẩn bị .env (copy từ .env.example, điền khóa thật). Không commit .env.
docker compose --profile prod up -d --build
```

- `db` (PostgreSQL 16 + pgvector) và `redis` (7) khởi động trước; `server` tự chạy `prisma migrate deploy` rồi start.
- `server` nhận `DATABASE_URL` / `REDIS_URL` trỏ tới service nội bộ `db` / `redis`, không publish cổng API ra ngoài.
- `client` (Nginx) phục vụ SPA tại `http://localhost:5173`, proxy `/api` và `/socket.io` tới `server`.
- Profile prod tắt đăng nhập demo (`ENABLE_DEMO_LOGIN=false`).

Kiểm tra nhanh: `curl http://localhost:5173/api/health` → `status: ok` (Redis và DB đều `up`).

## 7. Kiểm thử, Swagger và kịch bản Demo

| Lệnh / Đường dẫn | Mục đích |
| :--- | :--- |
| `cd server && npx tsc --noEmit && npm test` | Type-check và bộ test API (Vitest + Supertest) trên DB test |
| `cd client && npx tsc --noEmit && npm run build` | Type-check và build client |
| `DEMO_PW=<mật khẩu SUPER_ADMIN> node e2e/demo-flow.mjs` (tùy chọn `CHROME_PATH`) | Kịch bản Demo: landing → thi xếp lớp → đăng nhập → học phí → AI → an toàn & giám sát |
| `http://localhost:4000/api-docs` | Swagger UI (104 đường dẫn, 132 thao tác) |

Ảnh chụp giao diện nằm trong `docs/screenshots/`:
- `phase7-*-desktop.png` (`1280×720`) và `phase7-*-mobile.png` (`375×812`): rà soát toàn bộ màn hình chính.
- `demo-*.png`: các chặng của kịch bản Demo.
