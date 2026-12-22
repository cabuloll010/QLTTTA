import { randomUUID } from 'node:crypto';
import type { Request } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { env } from '../../config/env';
import type { AuthContext } from '../../middlewares/auth';
import { AppError } from '../../utils/apiResponse';
import { createEmbedding, requestAiJson } from '../../utils/aiClient';
import { safePromptSummary } from '../../utils/aiLog';
import { metaFromRequest } from '../audit/audit.service';
import type { KnowledgeCreateInput, KnowledgeListQuery, KnowledgeUpdateInput } from './ai.schema';

const selectDoc = { id: true, title: true, category: true, content: true, isActive: true, createdAt: true, updatedAt: true } as const;
const ragAnswerSchema = z.object({ answer: z.string().min(1).max(4000), citations: z.array(z.number().int().positive()).max(5) });

function assertManage(ctx: AuthContext) {
  if (!ctx.permissions.has('system.manage')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền quản lý tài liệu AI');
}
function assertQuery(ctx: AuthContext) {
  if (!ctx.permissions.has('system.manage') && !ctx.permissions.has('ai.chatbot')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền sử dụng trợ lý AI');
}
function writeLog(ctx: AuthContext, action: string, entityId: string, after: unknown, req: Request) {
  return prisma.auditLog.create({ data: { actorId: ctx.id, action, entity: 'KnowledgeDocument', entityId, afterJson: after as object, ...metaFromRequest(req) } });
}

async function storeEmbedding(documentId: string, content: string): Promise<void> {
  if (!env.isEmbeddingConfigured) return;
  const embedding = await createEmbedding(content);
  if (!embedding) return;
  const vector = `[${embedding.join(',')}]`;
  await prisma.$executeRaw`UPDATE "KnowledgeDocument" SET "embedding" = ${vector}::vector WHERE "id" = ${documentId}::uuid`;
}

export async function listKnowledge(ctx: AuthContext, query: KnowledgeListQuery) {
  assertManage(ctx);
  const where = {
    ...(query.category ? { category: query.category } : {}),
    ...(query.search
      ? { OR: [{ title: { contains: query.search, mode: 'insensitive' as const } }, { content: { contains: query.search, mode: 'insensitive' as const } }] }
      : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.knowledgeDocument.findMany({ where, orderBy: { updatedAt: 'desc' }, skip: (query.page - 1) * query.limit, take: query.limit, select: selectDoc }),
    prisma.knowledgeDocument.count({ where }),
  ]);
  return { rows, meta: { page: query.page, limit: query.limit, total } };
}

export async function createKnowledge(ctx: AuthContext, input: KnowledgeCreateInput, req: Request) {
  assertManage(ctx);
  const row = await prisma.knowledgeDocument.create({ data: { id: randomUUID(), ...input, authorId: ctx.id }, select: selectDoc });
  await storeEmbedding(row.id, `${row.title}\n${row.content}`).catch(() => undefined);
  await writeLog(ctx, 'AI_KNOWLEDGE_CREATED', row.id, { title: row.title, category: row.category, isActive: row.isActive }, req);
  return row;
}

export async function updateKnowledge(ctx: AuthContext, id: string, input: KnowledgeUpdateInput, req: Request) {
  assertManage(ctx);
  const before = await prisma.knowledgeDocument.findUnique({ where: { id }, select: { id: true, title: true, category: true, isActive: true } });
  if (!before) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy tài liệu tri thức');
  const row = await prisma.knowledgeDocument.update({ where: { id }, data: input, select: selectDoc });
  await storeEmbedding(row.id, `${row.title}\n${row.content}`).catch(() => undefined);
  await prisma.auditLog.create({
    data: {
      actorId: ctx.id,
      action: 'AI_KNOWLEDGE_UPDATED',
      entity: 'KnowledgeDocument',
      entityId: id,
      beforeJson: { title: before.title, category: before.category, isActive: before.isActive },
      afterJson: { title: row.title, category: row.category, isActive: row.isActive },
      ...metaFromRequest(req),
    },
  });
  return row;
}

export async function deleteKnowledge(ctx: AuthContext, id: string, req: Request) {
  assertManage(ctx);
  const before = await prisma.knowledgeDocument.findUnique({ where: { id }, select: { id: true, title: true, category: true } });
  if (!before) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy tài liệu tri thức');
  const row = await prisma.knowledgeDocument.update({ where: { id }, data: { isActive: false }, select: selectDoc });
  await writeLog(ctx, 'AI_KNOWLEDGE_ARCHIVED', id, { title: row.title, category: row.category, isActive: row.isActive }, req);
  return row;
}

function terms(text: string) {
  return Array.from(
    new Set(
      text
        .toLocaleLowerCase('vi-VN')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .split(/[^a-z0-9]+/)
        .filter((word) => word.length >= 2),
    ),
  );
}
function scoreDocument(questionTerms: string[], doc: { title: string; category: string; content: string }) {
  const corpus = terms(`${doc.title} ${doc.category} ${doc.content}`);
  const titleTerms = terms(doc.title);
  return questionTerms.reduce((sum, term) => sum + (corpus.includes(term) ? (titleTerms.includes(term) ? 3 : 1) : 0), 0);
}

async function retrieveDocuments(question: string) {
  if (env.isEmbeddingConfigured) {
    const embedding = await createEmbedding(question).catch(() => null);
    if (embedding) {
      const vector = `[${embedding.join(',')}]`;
      try {
        const rows = await prisma.$queryRaw<Array<{ id: string; title: string; category: string; content: string }>>`
          SELECT "id", "title", "category", "content"
          FROM "KnowledgeDocument"
          WHERE "isActive" = true AND "embedding" IS NOT NULL
          ORDER BY "embedding" <=> ${vector}::vector
          LIMIT 5
        `;
        if (rows.length > 0) return rows;
      } catch {
        // Fall back to deterministic lexical retrieval when pgvector data is unavailable.
      }
    }
  }
  const documents = await prisma.knowledgeDocument.findMany({ where: { isActive: true }, select: { id: true, title: true, category: true, content: true }, take: 500 });
  const questionTerms = terms(question);
  return documents
    .map((doc) => ({ doc, score: scoreDocument(questionTerms, doc) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map((item) => item.doc);
}

export async function ragChat(ctx: AuthContext, question: string) {
  assertQuery(ctx);
  const selected = await retrieveDocuments(question);
  if (selected.length === 0) {
    await prisma.aiQueryLog.create({ data: { userId: ctx.id, feature: 'CHATBOT_RAG', model: env.AI_MODEL_DEFAULT, promptSummary: safePromptSummary('CHATBOT_RAG', question, 'rag_retrieval'), status: 'SUCCESS', latencyMs: 0 } });
    return {
      answer: 'Tôi chưa tìm thấy tài liệu phù hợp để trả lời câu hỏi này. Vui lòng liên hệ tư vấn viên hoặc giáo vụ để được xác nhận.',
      sources: [] as Array<{ id: string; title: string; category: string }>,
    };
  }
  const context = selected.map((doc, index) => `[${index + 1}] ${doc.title} (${doc.category})\n${doc.content}`).join('\n\n');
  const fallback = { answer: 'Tôi chưa thể tổng hợp câu trả lời lúc này. Vui lòng xem các tài liệu nguồn hoặc liên hệ nhân viên phụ trách.', citations: selected.map((_, index) => index + 1) };
  const result = await requestAiJson({
    feature: 'CHATBOT_RAG',
    userId: ctx.id,
    timeoutMs: 15000,
    system: 'Bạn là trợ lý học vụ Meridian. Chỉ trả lời dựa trên NGỮ CẢNH được cung cấp; không bịa học phí, lịch khai giảng hoặc chính sách. Nếu thiếu dữ liệu, hãy nói rõ. Trả JSON gồm answer (tiếng Việt) và citations (mảng số thứ tự nguồn đã dùng).',
    prompt: `NGỮ CẢNH:\n${context}\n\nCÂU HỎI:\n${question}`,
    fallback,
    schema: ragAnswerSchema,
  });
  const cited = new Set(result.data.citations);
  return {
    answer: result.data.answer,
    sources: selected
      .map((doc, index) => ({ id: doc.id, title: doc.title, category: doc.category, ref: index + 1 }))
      .filter((source) => cited.size === 0 || cited.has(source.ref))
      .map(({ ref: _ref, ...source }) => source),
  };
}
