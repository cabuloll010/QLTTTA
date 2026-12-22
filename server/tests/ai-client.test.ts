import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

const createMock = vi.fn();
vi.mock('openai', () => ({
  default: class MockOpenAI {
    chat = { completions: { create: (...args: unknown[]) => createMock(...args) } };
  },
}));

const runKey = `AI${Date.now().toString(36).toUpperCase()}`;
let prisma: typeof import('../src/config/prisma').prisma;
let requestAiJson: typeof import('../src/utils/aiClient').requestAiJson;
let resetAiClientForTests: typeof import('../src/utils/aiClient').resetAiClientForTests;
let feature = '';

function response(content: string, usage = { prompt_tokens: 12, completion_tokens: 8 }) {
  return { choices: [{ message: { content } }], usage };
}

beforeAll(async () => {
  expect(process.env.DATABASE_URL ?? '').toContain('meridian_erp_e2e');
  process.env.AI_BASE_URL = 'http://ai.test.invalid/v1';
  process.env.AI_API_KEY = 'test-key';
  process.env.AI_MODEL_DEFAULT = 'bee-tok/deepseek-v4.1-flash-1214';
  prisma = (await import('../src/config/prisma')).prisma;
  const ai = await import('../src/utils/aiClient');
  requestAiJson = ai.requestAiJson;
  resetAiClientForTests = ai.resetAiClientForTests;
  feature = `TEST_${runKey}`;
});

beforeEach(() => {
  createMock.mockReset();
  resetAiClientForTests();
});

afterAll(async () => {
  await prisma.aiQueryLog.deleteMany({ where: { feature: { startsWith: `TEST_${runKey}` } } });
});

describe('Lát 6.1 — AI client wrapper an toàn', () => {
  const schema = z.object({ answer: z.string().min(1) });
  const base = {
    system: 'Trả lời tiếng Việt.',
    prompt: `Câu hỏi kiểm thử ${runKey} secret-prompt-marker`,
    fallback: { answer: 'Tạm thời chưa có kết quả' },
    schema,
  };

  it('validate JSON bằng Zod, trả dữ liệu hợp lệ và ghi AiQueryLog SUCCESS', async () => {
    createMock.mockResolvedValueOnce(response(JSON.stringify({ answer: 'Học phí khóa A1 là 4.800.000₫' })));
    const result = await requestAiJson({ ...base, feature: `${feature}_OK` });
    expect(result.ok).toBe(true);
    expect(result.data.answer).toContain('4.800.000');
    expect(createMock).toHaveBeenCalledTimes(1);
    const log = await prisma.aiQueryLog.findFirst({ where: { feature: `${feature}_OK` }, orderBy: { createdAt: 'desc' } });
    expect(log).toMatchObject({ status: 'SUCCESS', model: 'bee-tok/deepseek-v4.1-flash-1214', promptTokens: 12, completionTokens: 8 });
    expect(log?.latencyMs).toBeGreaterThanOrEqual(0);
    expect(log?.promptSummary).toContain('promptLength=');
    expect(log?.promptSummary).toContain('promptHash=');
    expect(log?.promptSummary).not.toContain('secret-prompt-marker');
  });

  it('retry 1 lần với thông báo sửa format khi JSON sai schema, sau đó dùng fallback', async () => {
    createMock
      .mockResolvedValueOnce(response(JSON.stringify({ answer: '' })))
      .mockResolvedValueOnce(response(JSON.stringify({ wrong: 'field' })));
    const result = await requestAiJson({ ...base, feature: `${feature}_INVALID` });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('invalid_response');
    expect(result.data).toEqual(base.fallback);
    expect(createMock).toHaveBeenCalledTimes(2);
    const secondCall = createMock.mock.calls[1]?.[0] as { messages: Array<{ content: string }> };
    expect(secondCall.messages[1]?.content).toContain('JSON đúng schema');
    const log = await prisma.aiQueryLog.findFirst({ where: { feature: `${feature}_INVALID` }, orderBy: { createdAt: 'desc' } });
    expect(log?.status).toBe('ERROR');
  });

  it('retry khi provider lỗi và trả fallback, đánh dấu TIMEOUT khi quá thời gian', async () => {
    const timeoutError = Object.assign(new Error('Request timed out'), { name: 'APIConnectionTimeoutError' });
    createMock.mockRejectedValue(timeoutError);
    const result = await requestAiJson({ ...base, feature: `${feature}_TIMEOUT`, timeoutMs: 50 });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('provider_error');
    expect(result.data).toEqual(base.fallback);
    expect(createMock).toHaveBeenCalledTimes(2);
    const log = await prisma.aiQueryLog.findFirst({ where: { feature: `${feature}_TIMEOUT` }, orderBy: { createdAt: 'desc' } });
    expect(log?.status).toBe('TIMEOUT');
    expect(log?.errorMessage).toContain('timed out');
  });

  it('retry JSON hỏng dạng văn bản không phải JSON rồi thành công lần 2', async () => {
    createMock
      .mockResolvedValueOnce(response('Xin lỗi, tôi không trả JSON.'))
      .mockResolvedValueOnce(response(JSON.stringify({ answer: 'Đã sửa định dạng' })));
    const result = await requestAiJson({ ...base, feature: `${feature}_RECOVER` });
    expect(result.ok).toBe(true);
    expect(result.data.answer).toBe('Đã sửa định dạng');
    expect(createMock).toHaveBeenCalledTimes(2);
    const log = await prisma.aiQueryLog.findFirst({ where: { feature: `${feature}_RECOVER` }, orderBy: { createdAt: 'desc' } });
    expect(log?.status).toBe('SUCCESS');
  });
});
