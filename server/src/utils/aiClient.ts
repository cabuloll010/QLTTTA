import OpenAI from 'openai';
import { env } from '../config/env';
import { logger } from '../config/logger';

let client: OpenAI | null = null;

export interface AiResult<T> {
  ok: boolean;
  data?: T;
  reason?: 'not_configured' | 'provider_error' | 'invalid_response';
}

/** Returns a safe fallback rather than throwing when AI is absent or unavailable. */
export async function requestAiJson<T>(input: {
  system: string;
  prompt: string;
  fallback: T;
  parse: (value: unknown) => T | null;
  timeoutMs?: number;
}): Promise<AiResult<T>> {
  if (!env.isAiConfigured || !env.AI_BASE_URL || !env.AI_API_KEY) {
    return { ok: false, data: input.fallback, reason: 'not_configured' };
  }

  try {
    client ??= new OpenAI({
      baseURL: env.AI_BASE_URL,
      apiKey: env.AI_API_KEY,
      timeout: input.timeoutMs ?? 8000,
      maxRetries: 0,
    });
    const response = await client.chat.completions.create({
      model: env.AI_MODEL_DEFAULT,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: input.system },
        { role: 'user', content: input.prompt },
      ],
    });
    const content = response.choices[0]?.message.content;
    if (!content) return { ok: false, data: input.fallback, reason: 'invalid_response' };
    const parsed = input.parse(JSON.parse(content) as unknown);
    return parsed === null
      ? { ok: false, data: input.fallback, reason: 'invalid_response' }
      : { ok: true, data: parsed };
  } catch (error) {
    logger.warn('AI không khả dụng; dùng fallback an toàn', {
      reason: error instanceof Error ? error.message : 'unknown',
    });
    return {
      ok: false,
      data: input.fallback,
      reason: env.isAiConfigured ? 'provider_error' : 'not_configured',
    };
  }
}
