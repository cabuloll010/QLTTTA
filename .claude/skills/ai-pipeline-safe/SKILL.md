---
name: ai-pipeline-safe
description: Tích hợp 8 năng lực AI qua API tương thích OpenAI (beeknoee) và PostgreSQL pgvector một cách an toàn, có timeout, validate JSON bằng Zod, fallback thân thiện và whitelist read-only cho Text-to-SQL.
---

# Quy tắc triển khai AI Pipeline an toàn

1. **Một client chung (`ai.client.ts`):** Đọc `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL_DEFAULT` (`bee-tok/deepseek-v4.1-flash-1214`), `AI_MODEL_FAST` (`deepseek/deepseek-v4.1-flash-1214`) từ `.env`. Thiết lập timeout (25s cho tác vụ thường, 15s cho SQL/chat) và log mọi lượt gọi vào bảng `AiQueryLog` (`feature`, `model`, `latencyMs`, `status`, `promptTokens`, `completionTokens`).
2. **Structured Output:** Các tính năng trả JSON (*Writing rubric*, *OCR*, *Sinh câu hỏi*, *Gợi ý lộ trình*) bắt buộc parse và kiểm tra bằng **Zod**. Nếu model trả lệch schema → retry 1 lần với thông báo sửa format → nếu vẫn lỗi thì trả fallback có nghĩa cho UI, không làm crash server.
3. **RAG trên `pgvector`:** Truy xuất top-K đoạn từ `KnowledgeDocument` có lọc trạng thái active, đính nguồn trích dẫn trong câu trả lời và dặn model *"không bịa học phí/lịch khai giảng ngoài ngữ cảnh cung cấp"*.
4. **Text-to-SQL an toàn tuyệt đối:** Chỉ chạy bằng kết nối `DATABASE_READONLY_URL` (`ai_readonly`), bọc `BEGIN READ ONLY` + `SET LOCAL statement_timeout = '5000'`, chỉ cho phép 1 câu `SELECT`/`WITH` duy nhất truy cập whitelist 8 view `v_ai_*`, chặn `;`, `--`, `/*`, `INSERT/UPDATE/DELETE/DROP/ALTER/COPY/GRANT/pg_`, ép `LIMIT 200`.
5. **Con người duyệt cuối (Human-in-the-loop):** Kết quả OCR, chấm nháp Writing và câu hỏi AI sinh ra luôn ở trạng thái `DRAFT` / điền sẵn form chờ người dùng xác nhận lưu.
