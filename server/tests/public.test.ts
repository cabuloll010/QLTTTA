import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';

const api = createApp();
const suffix = randomUUID().slice(0, 8);
let leadId: string | undefined;

describe('public landing API', () => {
  afterAll(async () => {
    if (leadId) await prisma.lead.deleteMany({ where: { id: leadId } });
  });

  it('returns only active public fields and offers no public Lead read route', async () => {
    const [courses, branches, leadRead] = await Promise.all([
      request(api).get('/api/public/courses'),
      request(api).get('/api/public/branches'),
      request(api).get('/api/public/leads'),
    ]);
    expect(courses.status).toBe(200);
    expect(branches.status).toBe(200);
    expect(leadRead.status).not.toBe(200);
    for (const course of courses.body.data.courses) {
      expect(Object.keys(course).sort()).toEqual(['code', 'description', 'durationMinutes', 'id', 'levelFrom', 'levelTo', 'name', 'totalSessions', 'track', 'tuitionFee'].sort());
    }
    for (const branch of branches.body.data.branches) {
      expect(Object.keys(branch).sort()).toEqual(['address', 'code', 'email', 'id', 'name', 'phone'].sort());
    }
  });

  it('rejects malformed phone and past appointment', async () => {
    const invalidPhone = await request(api).post('/api/public/leads').send({ fullName: 'Nguyễn Minh Anh', phone: '123' });
    expect(invalidPhone.status).toBe(400);
    const past = await request(api).post('/api/public/leads').send({ fullName: 'Nguyễn Minh Anh', phone: '0901234567', testScheduledAt: '2020-01-01T08:00:00.000Z' });
    expect(past.status).toBe(400);
  });

  it('creates a public lead and activity transactionally', async () => {
    const response = await request(api).post('/api/public/leads').send({ fullName: `Khách hàng ${suffix}`, phone: `09${suffix.replace(/[^0-9]/g, '').padEnd(8, '1').slice(0, 8)}`, email: `public-${suffix}@example.invalid` });
    expect(response.status).toBe(201);
    const lead = await prisma.lead.findFirst({ where: { email: `public-${suffix}@example.invalid` }, include: { activities: true } });
    expect(lead?.source).toBe('WEBSITE');
    expect(lead?.status).toBe('NEW');
    expect(lead?.activities).toHaveLength(1);
    leadId = lead?.id;
  });
});
