import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';

describe('security headers', () => {
  it('gắn header bảo mật chuẩn cho phản hồi API thành công', async () => {
    const response = await request(createApp()).get('/api/health');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-frame-options']).toBe('DENY');
    expect(response.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(response.headers['content-security-policy']).toContain("default-src 'none'");
    expect(response.headers['x-powered-by']).toBeUndefined();
  });

  it('gắn header bảo mật cả cho phản hồi lỗi 404', async () => {
    const response = await request(createApp()).get('/missing-route');
    expect(response.status).toBe(404);
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-frame-options']).toBe('DENY');
  });

  it('nới CSP có kiểm soát cho Swagger UI thay vì áp CSP API', async () => {
    const response = await request(createApp()).get('/api-docs/');
    expect(response.headers['content-security-policy']).toContain("script-src 'self' 'unsafe-inline'");
    expect(response.headers['x-frame-options']).toBe('DENY');
  });
});
