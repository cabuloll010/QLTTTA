# Meridian English ERP — Hệ thống Quản lý Trung tâm Tiếng Anh Đa chi nhánh

Đồ án Kết thúc Học phần (KTHP) — Lập trình Web  
**Sinh viên thực hiện:** Nguyễn Chánh Thuận  
**MSSV:** 25807700071 | **Lớp:** 25DATA1 (Khóa 2025–2029) | **Trường:** Đại học HUTECH  
**Định hướng kiến trúc:** All-in-One (**CRM Tuyển sinh + ERP Vận hành/Tài chính + Mini-LMS Học vụ**)  
**Chạy mục tiêu:** Local (`http://localhost:5173` & `http://localhost:4000`, Docker Compose local — không dùng tên miền)

---

## 1. Quy mô dự án

| Thành phần | Quy mô |
| :--- | :--- |
| **Phân hệ chức năng** | **22 phân hệ** chia 4 khối (CRM · Đào tạo/Vận hành · Học vụ/Mini-LMS · Tài chính/Nhân sự/Quản trị) |
| **Vai trò & Phân quyền** | **6 vai trò** qua **RBAC động** (`Super Admin`, `Quản lý chi nhánh / Giáo vụ`, `Tư vấn viên`, `Kế toán`, `Giảng viên / Trợ giảng`, `Học viên`) |
| **Cơ sở dữ liệu** | **PostgreSQL 16 (`pgvector`)** + **Prisma ORM** (46 bảng (models) chuẩn hóa & 26 enums, Audit Log bất biến `INSERT`-only, 8 SQL Views chỉ đọc cho AI) |
| **Tích hợp AI** | **8 năng lực AI chạy thật** qua API tương thích OpenAI (`beeknoee`: `bee-tok/deepseek-v4.1-flash-1214` mặc định / `deepseek/deepseek-v4.1-flash-1214` dự phòng tốc độ cao) |
| **Kiểm thử & Tài liệu** | `Vitest` + `Supertest` (Auth, RBAC/IDOR, Conflict Engine, Học phí), `Playwright` (E2E + PDF chứng chỉ/hóa đơn), `Swagger /api-docs` |

---

## 2. Công nghệ cốt lõi (Agent-First Stack)

* **Frontend (`client/`):** React 19, TypeScript, Vite, Tailwind CSS v4, `shadcn/ui`, TanStack Query v5, TanStack Table v8, React Hook Form + Zod, Recharts, `lucide-react`, Socket.IO Client, font `Be Vietnam Pro`.
* **Backend (`server/`):** Node.js 22+, Express, TypeScript, Prisma ORM, Zod, Socket.IO, `bcrypt`, `jsonwebtoken` (Access + Refresh Cookie `HttpOnly` xoay vòng), `otplib` (2FA TOTP), `file-type` (kiểm tra magic bytes upload), `exceljs`, `swagger-ui-express`, `nodemailer`, OpenAI SDK.
* **Database & Cache:** PostgreSQL 16 + `pgvector`, Redis 7 (rate limit, blacklist token, phiên QR động).
* **PDF & E2E:** Playwright (xuất chứng chỉ PDF gắn mã QR xác thực công khai `/verify/:code`, xuất biên lai học phí tiếng Việt chuẩn đẹp, kiểm thử E2E & chụp ảnh giao diện).
* **Hạ tầng:** Docker Compose local (PostgreSQL 16 + Redis 7 + Nginx/ModSecurity WAF tùy chọn chạy ở localhost).

---

## 3. Cấu trúc Workspace

```text
meridian-english-erp/
├── README.md                  # Tài liệu tổng quan & hướng dẫn khởi động
├── CLAUDE.md                  # Luật thép bắt buộc cho Claude Code CLI / AI Agent
├── SPEC.md                    # Đặc tả nghiệp vụ 22 phân hệ, 6 vai trò, 8 AI
├── DESIGN.md                  # Quy tắc UI/UX chống "mùi AI" (3 giao diện riêng)
├── ARCHITECTURE.md            # Kiến trúc hệ thống, ERD Mermaid, Sequence, Bảo mật
├── TASKS.md                   # Lộ trình 8 Phase (đi từng lát dọc, tick [x])
├── DEMO_SCRIPT.md             # Kịch bản thuyết trình live 3–5 phút & dự phòng
├── SKILLS_AND_PLUGINS.md      # Bộ skill cục bộ + danh sách repo cộng đồng uy tín
├── docker-compose.yml         # PostgreSQL 16 (pgvector) + Redis 7 + app profiles
├── .env.example               # Mẫu biến môi trường (copy thành .env)
├── .gitignore
├── setup.sh                   # Script khởi tạo thư mục & môi trường Ubuntu 24.04
├── .claude/
│   ├── settings.json          # Phân quyền an toàn cho Claude Code CLI
│   ├── commands/              # Slash commands: /next-slice, /verify-slice, /security-audit, /anti-ai-ui, /commit-and-handoff
│   └── skills/                # 5 skill nội bộ dùng ngay (vertical-slice, ui-anti-slop, security-hardening, ai-pipeline-safe, playwright-verify)
├── client/                    # React 19 + Vite + Tailwind v4 + shadcn/ui (agent dựng từ Phase 1)
├── server/
│   ├── prisma/
│   │   ├── schema.prisma      # Schema đầy đủ 46 bảng + pgvector
│   │   └── seed-plan.md       # Thiết kế dữ liệu mẫu 12 tháng (3 chi nhánh, ~450 HV)
│   └── sql/
│       └── readonly_ai_views.sql  # 8 SQL Views chỉ đọc + role ai_readonly cho Text-to-SQL
├── docs/                      # Tài liệu báo cáo, ERD, Swagger, ảnh screenshot Playwright
└── infra/                     # Nginx & ModSecurity WAF local config tùy chọn (Phase 7)
```

---

## 4. Khởi động nhanh từ số 0 (Ubuntu 24.04)

```bash
# 1. Giải nén vào thư mục workspace
mkdir -p ~/projects && cd ~/projects
unzip /path/to/meridian-english-erp-starter.zip
cd meridian-english-erp

# 2. Chạy script khởi tạo cấu trúc thư mục, kiểm tra tool & copy .env
chmod +x setup.sh
./setup.sh

# 3. Điền biến môi trường thật trong .env
#    (Đặc biệt là thông tin API / Base URL lấy từ dashboard platform.beeknoee.com)
nano .env

# 4. Bật PostgreSQL 16 (pgvector) + Redis 7
docker compose up -d db redis
docker compose ps

# 5. Mở Claude Code CLI và bắt đầu bằng lệnh đầu tiên
claude
```

**Prompt khởi động đầu tiên trong Claude Code CLI:**

> Đọc toàn bộ `CLAUDE.md`, `SPEC.md`, `DESIGN.md`, `ARCHITECTURE.md` và `TASKS.md`. Chưa viết code vội. Hãy kiểm tra `server/prisma/schema.prisma`, `docker-compose.yml` và tóm tắt kế hoạch thực thi **Phase 0 (Khởi tạo monorepo, cài package, chạy Prisma migration, áp dụng `readonly_ai_views.sql`, viết `seed.ts` 12 tháng dữ liệu thật)** rồi dừng lại chờ tôi xác nhận.

Sau khi xong Phase 0, bạn chỉ cần lặp đúng quy trình:
1. Gõ `/next-slice` để agent làm từng lát dọc theo `TASKS.md`.
2. Gõ `/verify-slice` để ép agent chạy đủ 3 cửa (`tsc`, `vitest/supertest`, `playwright`).
3. Gõ `/commit-and-handoff` → chạy `git commit` → gõ `/clear` rồi sang lát dọc kế tiếp.

---

## 5. Tài khoản mẫu (Demo)

Các tài khoản seed dưới đây dùng chung mật khẩu `ChangeMe@2026` trong môi trường local/demo; mật khẩu được cấu hình qua `DEMO_PASSWORD` trong `.env`.

| Vai trò | Email | Phạm vi |
| :--- | :--- | :--- |
| `SUPER_ADMIN` | `admin@meridian.edu.vn` | Toàn chuỗi (mặc định Thủ Đức) |
| `BRANCH_MANAGER` | `quanly.thuduc@meridian.edu.vn` | Cơ sở 1 – Thủ Đức |
| `COUNSELOR` | `tuvan.binhthanh@meridian.edu.vn` | Cơ sở 2 – Bình Thạnh |
| `ACCOUNTANT` | `ketoan@meridian.edu.vn` | Toàn chuỗi |
| `TEACHER` | `gv.minhthu@meridian.edu.vn` | Cơ sở 1 – Thủ Đức |
| `STUDENT` | `hv.minhanh@meridian.edu.vn` | Cơ sở 1 – Thủ Đức |

> Khi deploy production, hãy đổi mật khẩu và tắt đăng nhập demo (`ENABLE_DEMO_LOGIN=false`, `VITE_ENABLE_DEMO_LOGIN=false`).

---

## 6. Chạy full stack bằng Docker (profile `prod`)

```bash
# Chuẩn bị .env (copy từ .env.example, điền khóa thật). Không commit .env.
docker compose --profile prod up -d --build
```

* `db` (PostgreSQL 16 + pgvector) và `redis` (7) khởi động trước; `server` tự chạy `prisma migrate deploy` rồi start.
* `server` nhận `DATABASE_URL`/`REDIS_URL` trỏ tới service nội bộ `db`/`redis`, không publish cổng API ra ngoài.
* `client` (Nginx) phục vụ SPA tại `http://localhost:5173`, proxy `/api` và `/socket.io` tới `server`.
* Profile prod tắt đăng nhập demo (`ENABLE_DEMO_LOGIN=false`).

Kiểm tra nhanh: `curl http://localhost:5173/api/health` → `status: ok` (Redis và DB đều `up`).

---

## 7. Kiểm thử, Swagger và kịch bản Demo

| Lệnh | Mục đích |
| :--- | :--- |
| `cd server && npx tsc --noEmit && npm test` | Type-check và bộ test API (Vitest + Supertest) trên DB test |
| `cd client && npx tsc --noEmit && npm run build` | Type-check và build client |
| `DEMO_PW=<mật khẩu SUPER_ADMIN> node e2e/demo-flow.mjs` (tùy chọn `CHROME_PATH`) | Kịch bản Demo: landing → thi xếp lớp → đăng nhập → học phí → AI → an toàn & giám sát |
| `http://localhost:4000/api-docs` | Swagger UI (104 đường dẫn, 132 thao tác) |

Ảnh chụp giao diện nằm trong `docs/screenshots/`:
* `phase7-*-desktop.png` (1280×720) và `phase7-*-mobile.png` (375×812): rà soát toàn bộ màn hình chính.
* `demo-*.png`: các chặng của kịch bản Demo.
* `phase7-swagger.png`: Swagger UI.

Sơ đồ ERD và Sequence Diagrams (Mermaid) xem trong `ARCHITECTURE.md` mục 3–4.
