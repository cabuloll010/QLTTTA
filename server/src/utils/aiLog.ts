import { createHash } from 'node:crypto';
import { env } from '../config/env';

/** Short non-reversible fingerprint for debugging without storing prompt content. */
export function shortHash(value: string): string {
  return createHash('sha256').update(value).digest('hex').slice(0, 12);
}

/** Redacts common PII/secrets before anything is persisted to logs or returned in errors. */
export function redactSensitiveText(value: string): string {
  let output = value;
  for (const secret of [env.AI_API_KEY, env.AI_EMBEDDING_API_KEY]) {
    if (secret && secret.length >= 4) output = output.split(secret).join('[redacted]');
  }
  output = output.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]');
  output = output.replace(/(?<!\d)(?:\+?84|0)\d(?:[\s.-]?\d){7,10}(?!\d)/g, '[phone]');
  output = output.replace(/\b(?:sk|pk|api|key)[-_][A-Za-z0-9_-]{8,}\b/gi, '[token]');
  return output;
}

/** Safe AiQueryLog.promptSummary metadata: no raw user prompt, writing answer or embedded PII. */
export function safePromptSummary(feature: string, prompt: string, task = feature): string {
  return `feature=${redactSensitiveText(feature)}; task=${redactSensitiveText(task)}; promptLength=${prompt.length}; promptHash=${shortHash(prompt)}`;
}

/** SQL logs keep structure (views/columns) but never literal values that may echo user PII. */
export function redactSqlForLog(sql: string): string {
  return redactSensitiveText(sql.replace(/'(?:''|[^'])*'/g, '[literal]').replace(/['"]/g, '[quote]')).slice(0, 4000);
}

export function safeLogError(message: string | undefined): string | undefined {
  return message === undefined ? undefined : redactSensitiveText(message).slice(0, 300);
}
