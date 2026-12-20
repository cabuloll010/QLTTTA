# SKILLS_AND_PLUGINS.md — Bộ Skill, Slash Command & Plugin

## 1. Đã cài sẵn ngay trong workspace này (chạy offline, dùng ngay!)

### Slash Commands (`.claude/commands/`)
Gõ trực tiếp trong Claude Code CLI:
* `/next-slice` — Đọc `TASKS.md`, chọn đúng 1 lát dọc tiếp theo, lập kế hoạch ngắn, thực thi và tick hoàn thành.
* `/verify-slice` — Chạy đủ cổng kiểm chứng 3 bước (`tsc`, `vitest/supertest`, `playwright`).
* `/security-audit` — Rà soát toàn diện RBAC, IDOR, SQLi, XSS, magic bytes upload, Audit Log, Text-to-SQL readonly, secret.
* `/anti-ai-ui` — Kiểm tra toàn bộ UI `client/` theo `DESIGN.md` (chặn gradient tím, emoji, font lỗi dấu, mock data, responsive 375px).
* `/commit-and-handoff` — Tóm tắt thay đổi, cập nhật `TASKS.md`, tạo thông điệp `git commit` sạch trước khi gõ `/clear`.

### Local Skills (`.claude/skills/`)
Claude Code CLI sẽ tự tham chiếu theo ngữ cảnh tác vụ:
* `vertical-slice` — Quy trình triển khai 1 lát dọc trọn vẹn từ DB đến UI.
* `ui-anti-slop` — Chuẩn thiết kế EdTech/SaaS tiếng Việt phẳng, tin cậy, mật độ hợp lý.
* `security-hardening` — Checklist bảo mật cho Express + Prisma + PostgreSQL + Upload + AI.
* `ai-pipeline-safe` — Quy tắc gọi `beeknoee`, `pgvector` RAG, Text-to-SQL readonly và fallback/Zod schema.
* `playwright-verify` — Quy trình kiểm thử E2E, chụp screenshot 1280px/375px và render PDF tiếng Việt.

---

## 2. Repo skill & workflow cộng đồng nên cài thêm (tùy chọn)

> Lưu ý: Cách cài plugin/marketplace của Claude Code CLI thay đổi theo từng phiên bản — hãy mở README trên GitHub của từng repo để chạy đúng lệnh cài mới nhất, sau đó chỉ nạp những skill bạn thực sự cần để tránh tốn context token.

| Repo GitHub | Dùng cho việc gì | Skill nổi bật đáng lấy |
| :--- | :--- | :--- |
| **`obra/superpowers`** | Quy trình kỹ sư có kỷ luật | `brainstorming`, `writing-plans`, `executing-plans`, `test-driven-development`, `systematic-debugging`, `verification-before-completion` |
| **`anthropics/skills`** | Chất lượng UI & kiểm thử trình duyệt | `frontend-design`, `webapp-testing` (Playwright), `mcp-builder` |
| **`github/spec-kit`** | Quản lý đặc tả → kế hoạch → task có cấu trúc | Bộ quy trình spec-driven development |
| **`eyaltoledano/claude-task-master`** | Chia nhỏ roadmap lớn thành subtask khi mở rộng | Quản lý dependency giữa các phase |

### Mẹo giữ context nhẹ khi chạy với `beeknoee`
* **Không bật quá 3–5 skill/plugin nặng cùng lúc** — càng nhiều mô tả skill nạp vào system prompt, mỗi lượt request càng tốn token và dễ chậm ở bản free (`bee-tok/deepseek-v4.1-flash-1214`).
* Bộ `.claude/skills/` + `.claude/commands/` cục bộ trong repo này đã được viết gọn đúng trọng tâm đồ án nên **dùng được ngay mà không cần cài thêm cũng vẫn rất mượt**.
* Nếu bạn muốn cài thêm **Playwright MCP** hoặc **`anthropics/skills` (`frontend-design`, `webapp-testing`)**, ưu tiên 2 món đó trước vì mang lại hiệu quả trực quan rõ nhất.
