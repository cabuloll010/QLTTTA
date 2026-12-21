import { randomInt, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/config/prisma';

const api = createApp();
const suffix = randomUUID().slice(0, 8);
const trackedPhones = new Set<string>();
const trackedAttemptIds = new Set<string>();
let ipCounter = randomInt(10, 180);

function nextIp(): string {
  ipCounter += 1;
  return `10.${ipCounter % 250}.${randomInt(1, 250)}.${randomInt(1, 250)}`;
}

function makePhone(): string {
  return `08${randomInt(10000000, 99999999)}`;
}

async function getExam() {
  const response = await request(api).get('/api/public/placement-test');
  expect(response.status).toBe(200);
  return response.body.data.exam as {
    id: string;
    title: string;
    durationMinutes: number;
    totalQuestions: number;
    skills: Array<{ skill: string; label: string; count: number }>;
    questions: Array<{
      id: string;
      orderNo: number;
      points: number;
      skill: string;
      level: string;
      prompt: string;
      audioUrl: string | null;
      options: string[];
    }>;
  };
}

async function correctAnswers(examId: string): Promise<Array<{ questionId: string; answer: string }>> {
  const rows = await prisma.examQuestion.findMany({
    where: { examId },
    orderBy: { orderNo: 'asc' },
    include: { question: { select: { id: true, correctAnswer: true } } },
  });
  return rows.map((row) => ({ questionId: row.question.id, answer: row.question.correctAnswer }));
}

function postPlacement(body: Record<string, unknown>, ip = nextIp()) {
  return request(api).post('/api/public/placement-test/attempts').set('X-Forwarded-For', ip).send(body);
}

function collectKeys(value: unknown, keys = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value) collectKeys(item, keys);
  } else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      keys.add(key);
      collectKeys(child, keys);
    }
  }
  return keys;
}

let examId = '';
let examQuestions: Awaited<ReturnType<typeof correctAnswers>> = [];

beforeAll(async () => {
  const exam = await getExam();
  examId = exam.id;
  examQuestions = await correctAnswers(exam.id);
});

afterAll(async () => {
  const phones = Array.from(trackedPhones);
  if (phones.length === 0) return;
  const leads = await prisma.lead.findMany({ where: { phone: { in: phones } }, select: { id: true } });
  const leadIds = leads.map((lead) => lead.id);
  await prisma.placementAttempt.deleteMany({
    where: {
      OR: [
        { id: { in: Array.from(trackedAttemptIds) } },
        { leadId: { in: leadIds } },
        { candidatePhone: { in: phones } },
      ],
    },
  });
  await prisma.leadActivity.deleteMany({ where: { leadId: { in: leadIds } } });
  await prisma.lead.deleteMany({ where: { id: { in: leadIds } } });
});

describe('public placement test API', () => {
  it('returns a published placement exam without leaking answers and uses local audio', async () => {
    const exam = await getExam();
    expect(exam.title.length).toBeGreaterThan(0);
    expect(exam.durationMinutes).toBeGreaterThan(0);
    expect(exam.questions.length).toBe(exam.totalQuestions);
    expect(exam.questions.length).toBeGreaterThanOrEqual(10);

    const listening = exam.questions.filter((question) => question.skill === 'LISTENING');
    expect(listening.length).toBeGreaterThan(0);
    expect(listening.every((question) => question.audioUrl === '/audio/placement-listening-1.mp3')).toBe(true);
    for (const question of exam.questions) {
      expect(question.options.length).toBeGreaterThanOrEqual(2);
      expect(question.prompt.length).toBeGreaterThan(0);
    }

    const keys = collectKeys(exam);
    expect(keys.has('correctAnswer')).toBe(false);
    expect(keys.has('explanation')).toBe(false);
    expect(JSON.stringify(exam)).not.toContain('correctAnswer');
    expect(JSON.stringify(exam)).not.toContain('http://');
    expect(JSON.stringify(exam)).not.toContain('https://');

    const audioFile = path.resolve(__dirname, '../../client/public/audio/placement-listening-1.mp3');
    expect(fs.existsSync(audioFile)).toBe(true);
    expect(fs.statSync(audioFile).size).toBeGreaterThan(1024);
  });

  it('rejects malformed candidate data and invalid answer payloads', async () => {
    const phone = makePhone();
    trackedPhones.add(phone);
    const invalidPhone = await postPlacement({
      examId,
      candidateName: 'Nguyễn Minh Anh',
      candidatePhone: '123',
      answers: examQuestions.slice(0, 1),
    });
    expect(invalidPhone.status).toBe(400);
    expect(invalidPhone.body.error.code).toBe('VALIDATION_ERROR');

    const invalidEmail = await postPlacement({
      examId,
      candidateName: 'Nguyễn Minh Anh',
      candidatePhone: phone,
      candidateEmail: 'khong-phai-email',
      answers: examQuestions.slice(0, 1),
    });
    expect(invalidEmail.status).toBe(400);

    const unknownExam = await postPlacement({
      examId: randomUUID(),
      candidateName: 'Nguyễn Minh Anh',
      candidatePhone: phone,
      answers: examQuestions.slice(0, 1),
    });
    expect(unknownExam.status).toBe(404);
    expect(unknownExam.body.error.code).toBe('PLACEMENT_TEST_NOT_FOUND');

    const unknownQuestion = await postPlacement({
      examId,
      candidateName: 'Nguyễn Minh Anh',
      candidatePhone: phone,
      answers: [{ questionId: randomUUID(), answer: 'A' }],
    });
    expect(unknownQuestion.status).toBe(400);
    expect(unknownQuestion.body.error.details.some((item: { field?: string }) => item.field === 'answers.0.questionId')).toBe(true);

    const duplicateQuestion = await postPlacement({
      examId,
      candidateName: 'Nguyễn Minh Anh',
      candidatePhone: phone,
      answers: [examQuestions[0], examQuestions[0]],
    });
    expect(duplicateQuestion.status).toBe(400);
    expect(duplicateQuestion.body.error.details.some((item: { field?: string }) => item.field === 'answers.1.questionId')).toBe(true);
  });

  it('grades server-side, stores the attempt and creates a TESTED Lead transactionally', async () => {
    const phone = makePhone();
    trackedPhones.add(phone);
    const email = `placement-${suffix}@example.invalid`;
    const response = await postPlacement({
      examId,
      candidateName: 'Lê Hoàng Yến',
      candidatePhone: phone,
      candidateEmail: email,
      answers: examQuestions,
    });
    expect(response.status).toBe(201);
    const result = response.body.data.result;
    trackedAttemptIds.add(result.id);

    expect(result.totalScore).toBe(10);
    expect(result.maxScore).toBe(10);
    expect(result.correctCount).toBe(examQuestions.length);
    expect(result.totalQuestions).toBe(examQuestions.length);
    expect(result.recommendedLevel).toBe('B2');
    expect(result.skillScores.map((item: { skill: string }) => item.skill)).toEqual(['LISTENING', 'READING', 'GRAMMAR', 'VOCAB']);
    for (const skill of result.skillScores) {
      expect(skill.correct).toBe(skill.total);
      expect(skill.percent).toBe(100);
      expect(skill.score).toBe(10);
    }
    const responseText = JSON.stringify(response.body);
    expect(responseText).not.toContain('leadId');
    expect(responseText).not.toContain(phone);
    expect(responseText).not.toContain('"lead"');

    const lead = await prisma.lead.findFirst({
      where: { phone },
      include: { activities: true, placementAttempts: true },
    });
    expect(lead?.fullName).toBe('Lê Hoàng Yến');
    expect(lead?.email).toBe(email);
    expect(lead?.source).toBe('WEBSITE');
    expect(lead?.status).toBe('TESTED');
    expect(lead?.activities.filter((activity) => activity.type === 'TEST_COMPLETED')).toHaveLength(1);
    expect(lead?.placementAttempts).toHaveLength(1);
    expect(lead?.placementAttempts[0].leadId).toBe(lead?.id);
    expect(lead?.placementAttempts[0].recommendedLevel).toBe('B2');
    expect(Number(lead?.placementAttempts[0].totalScore)).toBe(10);
    expect(lead?.placementAttempts[0].submittedAt).not.toBeNull();
  });

  it('accepts partial answers, scores unanswered items as wrong and computes skill breakdown', async () => {
    const phone = makePhone();
    trackedPhones.add(phone);
    const response = await postPlacement({
      examId,
      candidateName: 'Trần Quốc Huy',
      candidatePhone: phone,
      answers: examQuestions.slice(0, 3),
    });
    expect(response.status).toBe(201);
    const result = response.body.data.result;
    trackedAttemptIds.add(result.id);
    expect(result.correctCount).toBe(3);
    expect(result.totalScore).toBe(3);
    expect(result.recommendedLevel).toBe('A1');
    expect(result.skillScores).toHaveLength(4);
    const listening = result.skillScores.find((item: { skill: string }) => item.skill === 'LISTENING');
    expect(listening.correct).toBe(3);
    expect(listening.total).toBe(3);
    expect(listening.percent).toBe(100);
    const reading = result.skillScores.find((item: { skill: string }) => item.skill === 'READING');
    expect(reading.correct).toBe(0);
    expect(reading.total).toBe(3);
    expect(reading.percent).toBe(0);

    const attempt = await prisma.placementAttempt.findUnique({ where: { id: result.id } });
    expect(Object.keys(attempt?.answersJson as Record<string, string>)).toHaveLength(3);
  });

  it('deduplicates Lead by phone, advances earlier statuses only and never exposes existing Lead data', async () => {
    const phone = makePhone();
    trackedPhones.add(phone);
    const oldName = 'Học viên cũ Nguyễn Văn Bình';
    const oldEmail = `old-${suffix}@example.invalid`;
    const oldNote = 'Ghi chú nội bộ không được lộ';
    const lead = await prisma.lead.create({
      data: {
        fullName: oldName,
        phone,
        email: oldEmail,
        source: 'WALK_IN',
        status: 'NEW',
        note: oldNote,
      },
    });

    const first = await postPlacement({
      examId,
      candidateName: 'Tên gửi mới',
      candidatePhone: phone,
      candidateEmail: `new-${suffix}@example.invalid`,
      answers: examQuestions.slice(0, 5),
    });
    expect(first.status).toBe(201);
    const firstResult = first.body.data.result;
    trackedAttemptIds.add(firstResult.id);
    const firstText = JSON.stringify(first.body);
    expect(firstText).not.toContain(lead.id);
    expect(firstText).not.toContain(oldName);
    expect(firstText).not.toContain(oldEmail);
    expect(firstText).not.toContain(oldNote);
    expect(firstText).not.toContain('leadId');

    let fresh = await prisma.lead.findUnique({ where: { id: lead.id }, include: { activities: true, placementAttempts: true } });
    expect(fresh?.status).toBe('TESTED');
    expect(fresh?.fullName).toBe(oldName);
    expect(fresh?.email).toBe(oldEmail);
    expect(fresh?.activities.filter((activity) => activity.type === 'STATUS_CHANGE')).toHaveLength(1);
    expect(fresh?.activities.filter((activity) => activity.type === 'TEST_COMPLETED')).toHaveLength(1);
    expect(fresh?.placementAttempts).toHaveLength(1);
    expect(fresh?.placementAttempts[0].leadId).toBe(lead.id);
    expect(await prisma.lead.count({ where: { phone } })).toBe(1);

    const second = await postPlacement({
      examId,
      candidateName: 'Tên gửi lần hai',
      candidatePhone: phone,
      answers: examQuestions.slice(0, 2),
    });
    expect(second.status).toBe(201);
    trackedAttemptIds.add(second.body.data.result.id);
    expect(JSON.stringify(second.body)).not.toContain(lead.id);
    expect(JSON.stringify(second.body)).not.toContain(oldName);

    fresh = await prisma.lead.findUnique({ where: { id: lead.id }, include: { activities: true, placementAttempts: true } });
    expect(fresh?.status).toBe('TESTED');
    expect(await prisma.lead.count({ where: { phone } })).toBe(1);
    expect(fresh?.activities.filter((activity) => activity.type === 'STATUS_CHANGE')).toHaveLength(1);
    expect(fresh?.activities.filter((activity) => activity.type === 'TEST_COMPLETED')).toHaveLength(2);
    expect(fresh?.placementAttempts).toHaveLength(2);
  });

  it('keeps a Lead already ENROLLED from being downgraded while still linking the attempt', async () => {
    const phone = makePhone();
    trackedPhones.add(phone);
    const lead = await prisma.lead.create({
      data: {
        fullName: 'Phạm Đức Khải',
        phone,
        source: 'REFERRAL',
        status: 'ENROLLED',
        convertedAt: new Date(),
      },
    });
    const response = await postPlacement({
      examId,
      candidateName: 'Phạm Đức Khải',
      candidatePhone: phone,
      answers: examQuestions,
    });
    expect(response.status).toBe(201);
    trackedAttemptIds.add(response.body.data.result.id);
    expect(JSON.stringify(response.body)).not.toContain(lead.id);
    expect(JSON.stringify(response.body)).not.toContain('leadId');

    const fresh = await prisma.lead.findUnique({ where: { id: lead.id }, include: { activities: true, placementAttempts: true } });
    expect(fresh?.status).toBe('ENROLLED');
    expect(fresh?.activities.filter((activity) => activity.type === 'STATUS_CHANGE')).toHaveLength(0);
    expect(fresh?.activities.filter((activity) => activity.type === 'TEST_COMPLETED')).toHaveLength(1);
    expect(fresh?.placementAttempts).toHaveLength(1);
    expect(fresh?.placementAttempts[0].leadId).toBe(lead.id);
  });

  it('rate limits placement submissions per IP with HTTP 429', async () => {
    const ip = nextIp();
    for (let attempt = 1; attempt <= 8; attempt += 1) {
      const response = await postPlacement({}, ip);
      expect(response.status).toBe(400);
    }
    const blocked = await postPlacement({}, ip);
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
  });
});
