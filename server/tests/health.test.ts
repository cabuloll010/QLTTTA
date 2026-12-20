import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';

describe('GET /api/health', () => {
  it('responds with local API status and optional integration fallbacks', async () => {
    const response = await request(createApp()).get('/api/health');
    expect([200, 503]).toContain(response.status);
    expect(response.body).toMatchObject({
      success: true,
      data: {
        status: expect.stringMatching(/^(ok|degraded|down)$/),
        services: { database: expect.any(String), redis: expect.any(String) },
        integrations: { ai: expect.any(String), smtp: expect.any(String) },
      },
    });
  });

  it('returns the standard Vietnamese error shape for unknown paths', async () => {
    const response = await request(createApp()).get('/missing-route');
    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({
      success: false,
      error: { code: 'NOT_FOUND', details: [] },
    });
  });
});
