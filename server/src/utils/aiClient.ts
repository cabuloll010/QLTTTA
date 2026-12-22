import OpenAI from 'openai';
import { z, type ZodType } from 'zod';
import { env } from '../config/env';
import { prisma } from '../config/prisma';
import { logger } from '../config/logger';
import { safeLogError, safePromptSummary } from './aiLog';

let client: OpenAI | null = null;

export interface AiResult<T> {
  ok: boolean;
  data: T;
  reason?: 'not_configured' | 'provider_error' | 'invalid_response';
}

export interface AiJsonInput<T> {
  feature: string;
  userId?: string;
  system: string;
  prompt: string;
  fallback: T;
  schema: ZodType<T>;
  timeoutMs?: number;
  model?: string;
  maxAttempts?: number;
  imageData?: Array<{ dataUrl: string; detail?: 'low' | 'high' | 'auto' }>;
}

/** Shared AI gateway client. Provider output is untrusted and is validated before use. */
export async function requestAiJson<T>(input: AiJsonInput<T>): Promise<AiResult<T>> {
  const model = input.model ?? env.AI_MODEL_DEFAULT;
  const summary = safePromptSummary(input.feature, input.prompt);
  const started = Date.now();
  let status = 'ERROR';
  let errorMessage: string | undefined;
  let promptTokens: number | undefined;
  let completionTokens: number | undefined;

  if (!env.isAiConfigured || !env.AI_BASE_URL || !env.AI_API_KEY) {
    status = 'ERROR';
    errorMessage = 'AI chưa được cấu hình';
    await writeLog(input, model, summary, started, status, errorMessage);
    return { ok: false, data: input.fallback, reason: 'not_configured' };
  }

  try {
    client ??= new OpenAI({ baseURL: env.AI_BASE_URL, apiKey: env.AI_API_KEY, timeout: input.timeoutMs ?? 25000, maxRetries: 0 });
    let lastReason: 'provider_error' | 'invalid_response' = 'provider_error';
    const maxAttempts = Math.max(1, Math.min(input.maxAttempts ?? 2, 3));
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      try {
        const response = await client.chat.completions.create({
          model,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: input.system },
            { role: 'user', content: input.imageData?.length
              ? [
                  { type: 'text', text: attempt === 0 ? input.prompt : `${input.prompt}\n\nLần trước JSON không hợp lệ. Hãy trả về JSON đúng schema, không thêm giải thích.` },
                  ...input.imageData.map((image) => ({ type: 'image_url' as const, image_url: { url: image.dataUrl, detail: image.detail ?? 'high' } })),
                ]
              : attempt === 0 ? input.prompt : `${input.prompt}\n\nLần trước JSON không hợp lệ. Hãy trả về JSON đúng schema, không thêm giải thích.` },
          ],
        }, { timeout: input.timeoutMs ?? 25000 });
        promptTokens = response.usage?.prompt_tokens;
        completionTokens = response.usage?.completion_tokens;
        const content = response.choices[0]?.message.content;
        let parsedJson: unknown;
        try { parsedJson = content ? JSON.parse(content) as unknown : null; } catch { parsedJson = null; }
        const parsed = input.schema.safeParse(parsedJson);
        if (parsed.success) {
          status = 'SUCCESS';
          errorMessage = undefined;
          return { ok: true, data: parsed.data };
        }
        lastReason = 'invalid_response';
      } catch (error) {
        lastReason = 'provider_error';
        const name = error instanceof Error ? error.name : '';
        const message = error instanceof Error ? error.message : '';
        const isTimeout = name === 'APIConnectionTimeoutError' || name === 'TimeoutError' || /timeout|timed out/i.test(message);
        status = isTimeout ? 'TIMEOUT' : 'ERROR';
        errorMessage = safeLogError(message) || 'Lỗi nhà cung cấp AI';
        if (attempt + 1 >= (input.maxAttempts ?? 2)) break;
      }
    }
    status = lastReason === 'invalid_response' ? 'ERROR' : status === 'TIMEOUT' ? 'TIMEOUT' : 'ERROR';
    errorMessage ??= 'AI trả dữ liệu không đúng định dạng';
    return { ok: false, data: input.fallback, reason: lastReason };
  } finally {
    await writeLog(input, model, summary, started, status, errorMessage, promptTokens, completionTokens);
  }
}

async function writeLog(input: { feature: string; userId?: string }, model: string, summary: string, started: number, status: string, errorMessage?: string, promptTokens?: number, completionTokens?: number) {
  try {
    await prisma.aiQueryLog.create({ data: { userId: input.userId, feature: input.feature, model, promptSummary: summary, status, latencyMs: Date.now() - started, promptTokens, completionTokens, errorMessage } });
  } catch (error) {
    logger.warn('Không thể ghi AiQueryLog', { reason: error instanceof Error ? error.message : 'unknown' });
  }
}

export const aiJsonObjectSchema = z.record(z.string(), z.unknown());

export interface TextCompletionInput {
  feature: string;
  userId?: string;
  system: string;
  prompt: string;
  timeoutMs?: number;
  maxAttempts?: number;
  skipLog?: boolean;
}
export interface TextCompletionResult {
  ok: boolean;
  text?: string;
  reason?: 'not_configured' | 'provider_error' | 'invalid_response';
}

/** Text completion for SQL generation; never executes the returned text. */
export async function requestAiText(input: TextCompletionInput): Promise<TextCompletionResult> {
  const model = env.AI_MODEL_DEFAULT;
  const summary = safePromptSummary(input.feature, input.prompt);
  const started = Date.now();
  let status = 'ERROR';
  let errorMessage: string | undefined;
  let promptTokens: number | undefined;
  let completionTokens: number | undefined;
  if (!env.isAiConfigured || !env.AI_BASE_URL || !env.AI_API_KEY) {
    if (!input.skipLog) await writeLog({ feature: input.feature, userId: input.userId }, model, summary, started, status, 'AI chưa được cấu hình');
    return { ok: false, reason: 'not_configured' };
  }
  try {
    client ??= new OpenAI({ baseURL: env.AI_BASE_URL, apiKey: env.AI_API_KEY, timeout: input.timeoutMs ?? 15000, maxRetries: 0 });
    const attempts = Math.max(1, Math.min(input.maxAttempts ?? 2, 3));
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      try {
        const response = await client.chat.completions.create({
          model,
          messages: [
            { role: 'system', content: input.system },
            { role: 'user', content: attempt === 0 ? input.prompt : `${input.prompt}\n\nChỉ trả về một câu SELECT hoặc WITH duy nhất, không markdown, không giải thích.` },
          ],
        }, { timeout: input.timeoutMs ?? 15000 });
        promptTokens = response.usage?.prompt_tokens;
        completionTokens = response.usage?.completion_tokens;
        const text = response.choices[0]?.message.content?.trim();
        if (!text) { errorMessage = 'AI trả câu trả lời rỗng'; continue; }
        status = 'SUCCESS';
        errorMessage = undefined;
        return { ok: true, text };
      } catch (error) {
        const name = error instanceof Error ? error.name : '';
        const message = error instanceof Error ? error.message : '';
        const isTimeout = name === 'APIConnectionTimeoutError' || name === 'TimeoutError' || /timeout|timed out/i.test(message);
        status = isTimeout ? 'TIMEOUT' : 'ERROR';
        errorMessage = safeLogError(message) || 'Lỗi nhà cung cấp AI';
      }
    }
    return { ok: false, reason: 'provider_error' };
  } finally {
    if (!input.skipLog) {
      if (errorMessage || status === 'TIMEOUT') status = status === 'TIMEOUT' ? 'TIMEOUT' : 'ERROR';
      await writeLog({ feature: input.feature, userId: input.userId }, model, summary, started, status, errorMessage, promptTokens, completionTokens);
    }
  }
}

/** Optional embedding call for pgvector RAG; returns null when not configured or unavailable. */
export async function createEmbedding(text: string): Promise<number[] | null> {
  if (!env.isEmbeddingConfigured || !env.AI_EMBEDDING_MODEL) return null;
  const baseURL = env.AI_EMBEDDING_BASE_URL ?? env.AI_BASE_URL;
  const apiKey = env.AI_EMBEDDING_API_KEY ?? env.AI_API_KEY;
  if (!baseURL || !apiKey) return null;
  try {
    const embeddingClient = new OpenAI({ baseURL, apiKey, timeout: 15000, maxRetries: 0 });
    const response = await embeddingClient.embeddings.create({ model: env.AI_EMBEDDING_MODEL, input: text.slice(0, 8000) });
    const vector = response.data[0]?.embedding;
    return Array.isArray(vector) && vector.length > 0 ? vector : null;
  } catch {
    return null;
  }
}

export function resetAiClientForTests(): void { client = null; }
