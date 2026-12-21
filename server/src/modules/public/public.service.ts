import { randomInt } from 'node:crypto';
import { CourseTrack, ExamType, LeadSource, LeadStatus, Prisma, type SkillType } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError, type ErrorDetail } from '../../utils/apiResponse';
import type { PlacementSubmitInput, PublicLeadInput } from './public.schema';

export async function listPublicCourses() {
  return prisma.course.findMany({
    where: { isActive: true }, orderBy: [{ track: 'asc' }, { code: 'asc' }],
    select: { id: true, code: true, name: true, track: true, levelFrom: true, levelTo: true, totalSessions: true, durationMinutes: true, tuitionFee: true, description: true },
  }).then(rows => rows.map(row => ({ ...row, tuitionFee: row.tuitionFee.toString() })));
}

export async function listPublicBranches() {
  return prisma.branch.findMany({ where: { isActive: true }, orderBy: { code: 'asc' },
    select: { id: true, code: true, name: true, address: true, phone: true, email: true },
  });
}

export async function createPublicLead(input: PublicLeadInput) {
  const email = input.email?.trim() || undefined;
  const branchId = input.branchId;
  const testScheduledAt = input.testScheduledAt ? new Date(input.testScheduledAt) : undefined;
  if (testScheduledAt && testScheduledAt.getTime() <= Date.now()) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Thời gian đặt lịch phải ở tương lai', [{ field: 'testScheduledAt', message: 'Vui lòng chọn thời gian trong tương lai' }]);
  }
  if (branchId) {
    const branch = await prisma.branch.findFirst({ where: { id: branchId, isActive: true }, select: { id: true } });
    if (!branch) throw new AppError(400, 'VALIDATION_ERROR', 'Chi nhánh không tồn tại hoặc đã ngừng hoạt động', [{ field: 'branchId', message: 'Chọn một chi nhánh đang hoạt động' }]);
  }
  return prisma.$transaction(async tx => {
    const lead = await tx.lead.create({ data: {
      fullName: input.fullName.trim(), phone: input.phone.trim(), email, branchId,
      interestedTrack: input.interestedTrack as CourseTrack | undefined,
      source: LeadSource.WEBSITE, status: LeadStatus.NEW, testScheduledAt,
    }, select: { id: true } });
    await tx.leadActivity.create({ data: {
      leadId: lead.id, type: testScheduledAt ? 'TEST_BOOKED' : 'CONSULTATION_REQUESTED',
      content: testScheduledAt ? 'Khách đăng ký tư vấn và đặt lịch kiểm tra đầu vào qua trang công khai.' : 'Khách đăng ký tư vấn qua trang công khai.',
      nextStep: testScheduledAt,
    } });
    return { received: true };
  });
}

const SKILL_LABELS: Record<string, string> = {
  LISTENING: 'Nghe hiểu',
  READING: 'Đọc hiểu',
  GRAMMAR: 'Ngữ pháp',
  VOCAB: 'Từ vựng',
};
const SKILL_ORDER: SkillType[] = ['LISTENING', 'READING', 'GRAMMAR', 'VOCAB'];
const MAX_PLACEMENT_SCORE = 10;

function shuffleItems<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function parseOptions(value: Prisma.JsonValue): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

function recommendLevel(percent: number): { code: string; label: string } {
  if (percent >= 80) return { code: 'B2', label: 'Trung cao cấp (B2)' };
  if (percent >= 60) return { code: 'B1', label: 'Trung cấp (B1)' };
  if (percent >= 40) return { code: 'A2', label: 'Sơ trung cấp (A2)' };
  return { code: 'A1', label: 'Sơ cấp (A1)' };
}

function assertExamOpen(exam: { startsAt: Date | null; endsAt: Date | null }): void {
  const now = Date.now();
  if (exam.startsAt && exam.startsAt.getTime() > now) {
    throw new AppError(400, 'EXAM_NOT_OPEN', 'Bài kiểm tra xếp lớp chưa đến thời gian mở');
  }
  if (exam.endsAt && exam.endsAt.getTime() < now) {
    throw new AppError(400, 'EXAM_CLOSED', 'Bài kiểm tra xếp lớp đã hết thời gian làm bài');
  }
}

export async function getPublicPlacementTest() {
  const now = new Date();
  const exam = await prisma.exam.findFirst({
    where: {
      type: ExamType.PLACEMENT,
      isPublished: true,
      AND: [
        { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
        { OR: [{ endsAt: null }, { endsAt: { gte: now } }] },
      ],
    },
    orderBy: { createdAt: 'desc' },
    include: {
      examQuestions: {
        orderBy: { orderNo: 'asc' },
        include: { question: true },
      },
    },
  });
  const graded = exam?.examQuestions.filter((item) => item.question.status === 'PUBLISHED') ?? [];
  if (!exam || graded.length === 0) {
    throw new AppError(404, 'PLACEMENT_TEST_UNAVAILABLE', 'Hiện chưa có bài kiểm tra xếp lớp nào đang mở. Vui lòng quay lại sau hoặc đăng ký tư vấn.');
  }

  const ordered = exam.shuffleQuestions ? shuffleItems(graded) : graded;
  const questions = ordered.map((item) => {
    const options = parseOptions(item.question.optionsJson);
    return {
      id: item.question.id,
      orderNo: item.orderNo,
      points: Number(item.points),
      skill: item.question.skill,
      level: item.question.level,
      difficulty: item.question.difficulty,
      prompt: item.question.prompt,
      audioUrl: item.question.audioUrl,
      options: exam.shuffleOptions ? shuffleItems(options) : options,
    };
  });

  const skillSummary = SKILL_ORDER
    .map((skill) => ({ skill, label: SKILL_LABELS[skill] ?? skill, count: questions.filter((q) => q.skill === skill).length }))
    .filter((item) => item.count > 0);

  return {
    id: exam.id,
    title: exam.title,
    durationMinutes: exam.durationMinutes,
    totalQuestions: questions.length,
    skills: skillSummary,
    questions,
  };
}

export async function submitPlacementTest(input: PlacementSubmitInput) {
  const exam = await prisma.exam.findFirst({
    where: { id: input.examId, type: ExamType.PLACEMENT, isPublished: true },
    include: {
      examQuestions: {
        orderBy: { orderNo: 'asc' },
        include: { question: true },
      },
    },
  });
  if (!exam) throw new AppError(404, 'PLACEMENT_TEST_NOT_FOUND', 'Không tìm thấy bài kiểm tra xếp lớp hoặc bài kiểm tra đã đóng');
  assertExamOpen(exam);

  const activeQuestions = exam.examQuestions.filter((item) => item.question.status === 'PUBLISHED');
  if (activeQuestions.length === 0) {
    throw new AppError(404, 'PLACEMENT_TEST_UNAVAILABLE', 'Bài kiểm tra xếp lớp chưa có câu hỏi hợp lệ');
  }

  const validQuestionIds = new Set(activeQuestions.map((item) => item.questionId));
  const answerMap = new Map<string, string>();
  const details: ErrorDetail[] = [];
  input.answers.forEach((entry, index) => {
    if (!validQuestionIds.has(entry.questionId)) {
      details.push({ field: `answers.${index}.questionId`, message: 'Câu hỏi không thuộc bài kiểm tra này' });
      return;
    }
    if (answerMap.has(entry.questionId)) {
      details.push({ field: `answers.${index}.questionId`, message: 'Câu hỏi bị trả lời trùng lặp' });
      return;
    }
    answerMap.set(entry.questionId, entry.answer.trim());
  });
  if (details.length > 0) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Dữ liệu gửi lên không hợp lệ', details);
  }

  interface SkillAggregate { correct: number; total: number; pointsEarned: number; pointsTotal: number }
  const aggregates = new Map<SkillType, SkillAggregate>();
  let totalPoints = 0;
  let earnedPoints = 0;
  let correctCount = 0;

  for (const item of activeQuestions) {
    const { question } = item;
    const points = Number(item.points);
    const bucket = aggregates.get(question.skill) ?? { correct: 0, total: 0, pointsEarned: 0, pointsTotal: 0 };
    bucket.total += 1;
    bucket.pointsTotal += points;
    totalPoints += points;
    const submitted = answerMap.get(question.id);
    const isCorrect = submitted !== undefined && submitted.trim().toLowerCase() === question.correctAnswer.trim().toLowerCase();
    if (isCorrect) {
      bucket.correct += 1;
      bucket.pointsEarned += points;
      earnedPoints += points;
      correctCount += 1;
    }
    aggregates.set(question.skill, bucket);
  }

  const totalScore = totalPoints > 0 ? Math.round((earnedPoints / totalPoints) * MAX_PLACEMENT_SCORE * 100) / 100 : 0;
  const percentOverall = totalPoints > 0 ? (earnedPoints / totalPoints) * 100 : 0;
  const level = recommendLevel(percentOverall);

  const orderedSkills = [
    ...SKILL_ORDER.filter((skill) => aggregates.has(skill)),
    ...Array.from(aggregates.keys()).filter((skill) => !SKILL_ORDER.includes(skill)),
  ];
  const skillScores = orderedSkills.flatMap((skill) => {
    const bucket = aggregates.get(skill);
    if (!bucket) return [];
    const percent = bucket.pointsTotal > 0 ? Math.round((bucket.pointsEarned / bucket.pointsTotal) * 100) : 0;
    const score = bucket.pointsTotal > 0 ? Math.round((bucket.pointsEarned / bucket.pointsTotal) * MAX_PLACEMENT_SCORE * 100) / 100 : 0;
    return {
      skill,
      label: SKILL_LABELS[skill] ?? skill,
      correct: bucket.correct,
      total: bucket.total,
      percent,
      score,
    };
  });
  const skillScoresJson = Object.fromEntries(
    skillScores.map(({ skill, correct, total, percent, score }) => [skill, { correct, total, percent, score }]),
  );

  const candidateName = input.candidateName.trim();
  const candidatePhone = input.candidatePhone.trim();
  const candidateEmail = input.candidateEmail?.trim() || null;
  const answersJson = Object.fromEntries(answerMap);
  const submittedAt = new Date();

  const created = await prisma.$transaction(async (tx) => {
    const existingLead = await tx.lead.findFirst({
      where: { phone: candidatePhone },
      orderBy: { createdAt: 'desc' },
      select: { id: true, status: true },
    });
    const summary = `Hoàn thành bài kiểm tra xếp lớp đầu vào: ${correctCount}/${activeQuestions.length} câu đúng, ${totalScore.toFixed(2)}/${MAX_PLACEMENT_SCORE} điểm, trình độ gợi ý ${level.code}.`;

    let leadId: string;
    if (existingLead) {
      leadId = existingLead.id;
      const canAdvanceToTested = existingLead.status === LeadStatus.NEW
        || existingLead.status === LeadStatus.CONTACTED
        || existingLead.status === LeadStatus.TEST_SCHEDULED;
      if (canAdvanceToTested) {
        await tx.lead.update({ where: { id: existingLead.id }, data: { status: LeadStatus.TESTED } });
        await tx.leadActivity.create({
          data: {
            leadId,
            type: 'STATUS_CHANGE',
            content: 'Trạng thái tự động cập nhật sang Đã test sau khi hoàn thành bài kiểm tra xếp lớp.',
          },
        });
      }
      await tx.leadActivity.create({ data: { leadId, type: 'TEST_COMPLETED', content: summary } });
    } else {
      const lead = await tx.lead.create({
        data: {
          fullName: candidateName,
          phone: candidatePhone,
          email: candidateEmail,
          source: LeadSource.WEBSITE,
          status: LeadStatus.TESTED,
        },
        select: { id: true },
      });
      leadId = lead.id;
      await tx.leadActivity.create({ data: { leadId, type: 'TEST_COMPLETED', content: summary } });
    }

    const attempt = await tx.placementAttempt.create({
      data: {
        leadId,
        examId: exam.id,
        candidateName,
        candidatePhone,
        candidateEmail,
        answersJson: answersJson as Prisma.InputJsonValue,
        totalScore,
        skillScoresJson: skillScoresJson as Prisma.InputJsonValue,
        recommendedLevel: level.code,
        submittedAt,
      },
      select: { id: true, submittedAt: true },
    });
    return attempt;
  });

  return {
    id: created.id,
    examId: exam.id,
    examTitle: exam.title,
    submittedAt: created.submittedAt?.toISOString() ?? submittedAt.toISOString(),
    totalScore,
    maxScore: MAX_PLACEMENT_SCORE,
    correctCount,
    totalQuestions: activeQuestions.length,
    recommendedLevel: level.code,
    recommendedLevelLabel: level.label,
    skillScores,
  };
}
