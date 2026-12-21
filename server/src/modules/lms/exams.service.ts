import { randomInt, randomUUID } from 'node:crypto';
import path from 'node:path';
import type { Prisma, SkillType } from '@prisma/client';
import type { Request } from 'express';
import { prisma } from '../../config/prisma';
import { AppError } from '../../utils/apiResponse';
import type { AuthContext } from '../../middlewares/auth';
import { persistUpload, removeStoredFile, type VerifiedUpload } from '../../middlewares/upload';
import { auditInTx } from '../students/students.service';
import { metaFromRequest } from '../audit/audit.service';
import type {
  ExamCreateInput,
  ExamUpdateInput,
  ProctorEventInput,
  QuestionCreateInput,
  QuestionUpdateInput,
  SaveAnswersInput,
} from './exams.schema';

export const PROCTOR_EVENT_LIMIT = 200;
export const SUBMIT_GRACE_MS = 10_000;

interface AttemptQuestionSnapshot {
  questionId: string;
  order: number;
  points: number;
  optionOrder: string[];
  selectedAnswer: string | null;
}

interface StaffClassRow {
  branchId: string;
  mainTeacherUserId: string;
  assistantTeacherUserId: string | null;
}

const QUESTION_SELECT = {
  id: true,
  courseId: true,
  skill: true,
  level: true,
  difficulty: true,
  prompt: true,
  audioUrl: true,
  optionsJson: true,
  correctAnswer: true,
  explanation: true,
  status: true,
  aiGenerated: true,
  createdAt: true,
} satisfies Prisma.QuestionBankSelect;

function shuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function parseOptions(value: Prisma.JsonValue | null): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

function hasClassManagerScope(ctx: AuthContext, branchId: string): boolean {
  return Boolean(
    ctx.branchId && ctx.branchId === branchId &&
    (ctx.permissions.has('class.manage') || ctx.permissions.has('branch.manage')),
  );
}

function assertStaffClass(ctx: AuthContext, row: StaffClassRow, permission: string): void {
  if (ctx.permissions.has('system.manage')) return;
  const teacher = ctx.permissions.has(permission) &&
    (ctx.id === row.mainTeacherUserId || ctx.id === row.assistantTeacherUserId);
  const manager = ctx.permissions.has(permission) && hasClassManagerScope(ctx, row.branchId);
  if (!teacher && !manager) {
    throw new AppError(403, 'FORBIDDEN', 'Chỉ giảng viên phụ trách hoặc quản lý đúng chi nhánh mới thao tác được lớp này');
  }
}

function toStaffRow(cls: {
  branchId: string;
  mainTeacher: { userId: string };
  assistantTeacher: { userId: string } | null;
}): StaffClassRow {
  return {
    branchId: cls.branchId,
    mainTeacherUserId: cls.mainTeacher.userId,
    assistantTeacherUserId: cls.assistantTeacher?.userId ?? null,
  };
}

async function classForStaff(ctx: AuthContext, classId: string, permission: string) {
  const cls = await prisma.class.findUnique({
    where: { id: classId },
    select: {
      id: true,
      code: true,
      name: true,
      branchId: true,
      mainTeacher: { select: { userId: true } },
      assistantTeacher: { select: { userId: true } },
    },
  });
  if (!cls) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy lớp học');
  assertStaffClass(ctx, toStaffRow(cls), permission);
  return cls;
}

async function examForStaff(ctx: AuthContext, examId: string, permission: 'lms.manage_exam' | 'lms.view') {
  if (!ctx.permissions.has(permission)) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền thao tác đề thi');
  const exam = await prisma.exam.findUnique({
    where: { id: examId },
    select: {
      id: true,
      classId: true,
      title: true,
      type: true,
      isPublished: true,
      durationMinutes: true,
      shuffleQuestions: true,
      shuffleOptions: true,
      startsAt: true,
      endsAt: true,
      class: {
        select: {
          branchId: true,
          mainTeacher: { select: { userId: true } },
          assistantTeacher: { select: { userId: true } },
        },
      },
    },
  });
  if (!exam) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy đề thi');
  if (!exam.classId || !exam.class || exam.type === 'PLACEMENT') {
    throw new AppError(403, 'FORBIDDEN', 'Đề thi không thuộc lớp học nội bộ');
  }
  assertStaffClass(ctx, toStaffRow(exam.class), permission);
  return exam;
}

async function activeStudentForClass(ctx: AuthContext, classId: string) {
  if (!ctx.permissions.has('lms.take_exam')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền làm bài thi');
  const student = await prisma.studentProfile.findUnique({ where: { userId: ctx.id }, select: { id: true } });
  if (!student) throw new AppError(403, 'FORBIDDEN', 'Tài khoản hiện tại không phải tài khoản học viên');
  const enrollment = await prisma.enrollment.findFirst({
    where: { studentId: student.id, classId, status: 'ACTIVE' },
    select: { id: true },
  });
  if (!enrollment) throw new AppError(403, 'FORBIDDEN', 'Bạn không có ghi danh đang hoạt động trong lớp này');
  return student;
}

function assertExamWindow(exam: { startsAt: Date | null; endsAt: Date | null }): void {
  const now = Date.now();
  if (exam.startsAt && exam.startsAt.getTime() > now) {
    throw new AppError(409, 'EXAM_NOT_OPEN', 'Đề thi chưa đến thời gian mở');
  }
  if (exam.endsAt && exam.endsAt.getTime() < now) {
    throw new AppError(409, 'EXAM_CLOSED', 'Đề thi đã đóng');
  }
}

function decodeSnapshot(value: Prisma.JsonValue | null): AttemptQuestionSnapshot[] {
  if (!Array.isArray(value)) return [];
  const rows: AttemptQuestionSnapshot[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const obj = raw as Prisma.JsonObject;
    const questionId = typeof obj.questionId === 'string' ? obj.questionId : '';
    if (!questionId) continue;
    rows.push({
      questionId,
      order: typeof obj.order === 'number' ? obj.order : rows.length + 1,
      points: typeof obj.points === 'number' ? obj.points : 1,
      optionOrder: Array.isArray(obj.optionOrder) ? obj.optionOrder.filter((x): x is string => typeof x === 'string') : [],
      selectedAnswer: typeof obj.selectedAnswer === 'string' ? obj.selectedAnswer : null,
    });
  }
  return rows.sort((a, b) => a.order - b.order);
}

function attemptView(row: {
  id: string;
  examId: string;
  startedAt: Date;
  serverExpiresAt: Date;
  submittedAt: Date | null;
  autoSubmitted: boolean;
  tabSwitchCount: number;
  totalScore: Prisma.Decimal | null;
  answersJson: Prisma.JsonValue | null;
}) {
  const snapshot = decodeSnapshot(row.answersJson);
  return {
    id: row.id,
    examId: row.examId,
    startedAt: row.startedAt,
    serverExpiresAt: row.serverExpiresAt,
    serverNow: new Date(),
    remainingSeconds: Math.max(0, Math.ceil((row.serverExpiresAt.getTime() - Date.now()) / 1000)),
    submittedAt: row.submittedAt,
    autoSubmitted: row.autoSubmitted,
    tabSwitchCount: row.tabSwitchCount,
    totalScore: row.totalScore === null ? null : Number(row.totalScore),
    questionOrder: snapshot.map((item) => item.questionId),
    answers: snapshot.filter((item) => item.selectedAnswer !== null).map((item) => ({
      questionId: item.questionId,
      answer: item.selectedAnswer,
    })),
  };
}

function sanitizeQuestionForStudent(q: {
  id: string;
  skill: SkillType;
  level: string;
  difficulty: number;
  prompt: string;
  audioUrl: string | null;
  optionsJson: Prisma.JsonValue | null;
}, snapshot: AttemptQuestionSnapshot) {
  return {
    id: q.id,
    skill: q.skill,
    level: q.level,
    difficulty: q.difficulty,
    prompt: q.prompt,
    audioUrl: q.audioUrl,
    options: snapshot.optionOrder,
    points: snapshot.points,
    selectedAnswer: snapshot.selectedAnswer,
  };
}

function parseOptionsInput(value: unknown): string[] | undefined {
  if (typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value);
      return Array.isArray(parsed) ? parsed.map((item) => String(item)) : undefined;
    } catch {
      return undefined;
    }
  }
  return Array.isArray(value) ? value.map((item) => String(item)) : undefined;
}

export function normalizeQuestionBody(raw: Record<string, unknown>): Record<string, unknown> {
  const body: Record<string, unknown> = { ...raw };
  if (body.options !== undefined) body.options = parseOptionsInput(body.options);
  if (typeof body.difficulty === 'string' && body.difficulty.trim()) body.difficulty = Number(body.difficulty);
  if (typeof body.courseId === 'string' && body.courseId.trim() === '') body.courseId = null;
  if (typeof body.explanation === 'string' && body.explanation.trim() === '') body.explanation = null;
  if (typeof body.status === 'string' && body.status.trim() === '') delete body.status;
  return body;
}

async function audit(req: Request, actorId: string, action: string, entity: string, entityId: string, before: unknown, after: unknown) {
  await prisma.$transaction((tx) =>
    auditInTx(tx, actorId, action, entity, entityId, before, after, metaFromRequest(req)),
  );
}

export async function listQuestions(
  ctx: AuthContext,
  query: { search?: string; skill?: SkillType; status?: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED'; level?: string; page: number; limit: number },
) {
  if (!ctx.permissions.has('lms.manage_exam')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem ngân hàng câu hỏi');
  const where: Prisma.QuestionBankWhereInput = {
    ...(query.skill ? { skill: query.skill } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.level ? { level: query.level } : {}),
    ...(query.search ? { prompt: { contains: query.search, mode: 'insensitive' } } : {}),
  };
  const [total, rows] = await prisma.$transaction([
    prisma.questionBank.count({ where }),
    prisma.questionBank.findMany({
      where,
      orderBy: [{ skill: 'asc' }, { level: 'asc' }, { createdAt: 'desc' }],
      skip: (query.page - 1) * query.limit,
      take: query.limit,
      select: QUESTION_SELECT,
    }),
  ]);
  return {
    rows: rows.map((row) => ({ ...row, options: parseOptions(row.optionsJson) })),
    meta: { page: query.page, limit: query.limit, total, totalPages: Math.max(1, Math.ceil(total / query.limit)) },
  };
}

export async function createQuestion(ctx: AuthContext, input: QuestionCreateInput, audio: VerifiedUpload | undefined, req: Request) {
  if (!ctx.permissions.has('lms.manage_exam')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền tạo câu hỏi');
  if (input.skill === 'LISTENING' && !audio) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Câu hỏi Listening cần có tệp audio MP3 hoặc WAV', [
      { field: 'file', message: 'Tệp audio là bắt buộc với kỹ năng Nghe' },
    ]);
  }
  if (input.courseId) {
    const course = await prisma.course.findUnique({ where: { id: input.courseId }, select: { id: true } });
    if (!course) throw new AppError(400, 'VALIDATION_ERROR', 'Khóa học không tồn tại', [{ field: 'courseId', message: 'Không tìm thấy khóa học' }]);
  }
  const id = randomUUID();
  const fileName = audio ? `${randomUUID()}.${audio.ext}` : null;
  const audioUrl = audio ? `/api/lms/question-audio/${fileName}` : null;
  const storagePath = audio ? await persistUpload('exam-audio', audio, fileName!.replace(/\.[^.]+$/, '')) : null;
  try {
    const row = await prisma.$transaction(async (tx) => {
      const created = await tx.questionBank.create({
        data: {
          id,
          courseId: input.courseId ?? null,
          skill: input.skill,
          level: input.level,
          difficulty: input.difficulty,
          prompt: input.prompt,
          audioUrl,
          optionsJson: input.options as Prisma.InputJsonValue,
          correctAnswer: input.correctAnswer,
          explanation: input.explanation ?? null,
          status: input.status,
        },
        select: QUESTION_SELECT,
      });
      await auditInTx(tx, ctx.id, 'QUESTION_BANK_CREATED', 'QuestionBank', id, undefined, {
        skill: created.skill,
        level: created.level,
        status: created.status,
        hasAudio: Boolean(audioUrl),
      }, metaFromRequest(req));
      return created;
    });
    return { ...row, options: parseOptions(row.optionsJson) };
  } catch (error) {
    await removeStoredFile(storagePath);
    throw error;
  }
}

export async function updateQuestion(ctx: AuthContext, questionId: string, input: QuestionUpdateInput, audio: VerifiedUpload | undefined, req: Request) {
  if (!ctx.permissions.has('lms.manage_exam')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền sửa câu hỏi');
  const existing = await prisma.questionBank.findUnique({ where: { id: questionId }, select: QUESTION_SELECT });
  if (!existing) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy câu hỏi');
  const activeAttempt = await prisma.examAttempt.count({
    where: {
      submittedAt: null,
      serverExpiresAt: { gt: new Date() },
      exam: { examQuestions: { some: { questionId } } },
    },
  });
  if (activeAttempt > 0 && (input.correctAnswer !== undefined || input.options !== undefined)) {
    throw new AppError(409, 'QUESTION_IN_ACTIVE_EXAM', 'Không thể đổi đáp án câu hỏi khi học viên đang làm bài');
  }
  const nextSkill = input.skill ?? existing.skill;
  if (nextSkill === 'LISTENING' && !existing.audioUrl && !audio) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Câu hỏi Listening cần có tệp audio MP3 hoặc WAV', [
      { field: 'file', message: 'Tệp audio là bắt buộc với kỹ năng Nghe' },
    ]);
  }
  if (input.options !== undefined && input.correctAnswer === undefined) {
    if (!input.options.includes(existing.correctAnswer)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Đáp án đúng hiện tại không còn trong danh sách lựa chọn mới', [
        { field: 'correctAnswer', message: 'Chọn lại đáp án đúng khớp với lựa chọn' },
      ]);
    }
  }
  const nextAudioName = audio ? `${randomUUID()}.${audio.ext}` : null;
  const nextAudioUrl = nextAudioName ? `/api/lms/question-audio/${nextAudioName}` : undefined;
  const nextStoragePath = audio ? await persistUpload('exam-audio', audio, nextAudioName!.replace(/\.[^.]+$/, '')) : null;
  try {
    const saved = await prisma.$transaction(async (tx) => {
      const row = await tx.questionBank.update({
        where: { id: questionId },
        data: {
          ...(input.courseId !== undefined ? { courseId: input.courseId } : {}),
          ...(input.skill !== undefined ? { skill: input.skill } : {}),
          ...(input.level !== undefined ? { level: input.level } : {}),
          ...(input.difficulty !== undefined ? { difficulty: input.difficulty } : {}),
          ...(input.prompt !== undefined ? { prompt: input.prompt } : {}),
          ...(input.options !== undefined ? { optionsJson: input.options as Prisma.InputJsonValue } : {}),
          ...(input.correctAnswer !== undefined ? { correctAnswer: input.correctAnswer } : {}),
          ...(input.explanation !== undefined ? { explanation: input.explanation } : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(nextAudioUrl ? { audioUrl: nextAudioUrl } : {}),
        },
        select: QUESTION_SELECT,
      });
      await auditInTx(tx, ctx.id, 'QUESTION_BANK_UPDATED', 'QuestionBank', questionId, {
        skill: existing.skill,
        level: existing.level,
        difficulty: existing.difficulty,
        status: existing.status,
        correctAnswer: existing.correctAnswer,
      }, {
        skill: row.skill,
        level: row.level,
        difficulty: row.difficulty,
        status: row.status,
        correctAnswer: row.correctAnswer,
        hasAudio: Boolean(row.audioUrl),
      }, metaFromRequest(req));
      return row;
    });
    if (nextAudioUrl && existing.audioUrl?.startsWith('/api/lms/question-audio/')) {
      await removeStoredFile(`exam-audio/${path.basename(existing.audioUrl)}`);
    }
    return { ...saved, options: parseOptions(saved.optionsJson) };
  } catch (error) {
    await removeStoredFile(nextStoragePath);
    throw error;
  }
}

export async function deleteQuestion(ctx: AuthContext, questionId: string, req: Request) {
  if (!ctx.permissions.has('lms.manage_exam')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xóa câu hỏi');
  const existing = await prisma.questionBank.findUnique({ where: { id: questionId }, select: QUESTION_SELECT });
  if (!existing) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy câu hỏi');
  const used = await prisma.examQuestion.count({ where: { questionId } });
  if (used > 0) throw new AppError(409, 'QUESTION_IN_USE', 'Không thể xóa câu hỏi đang nằm trong đề thi');
  await audit(req, ctx.id, 'QUESTION_BANK_DELETED', 'QuestionBank', questionId, {
    skill: existing.skill,
    level: existing.level,
    status: existing.status,
  }, undefined);
  await prisma.questionBank.delete({ where: { id: questionId } });
  if (existing.audioUrl?.startsWith('/api/lms/question-audio/')) {
    await removeStoredFile(`exam-audio/${path.basename(existing.audioUrl)}`);
  }
  return { id: questionId };
}

export async function listExams(ctx: AuthContext, query: { search?: string; type?: 'MIDTERM' | 'FINAL' | 'QUIZ' }) {
  if (!ctx.permissions.has('lms.view')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem đề thi');
  const isStaff = ctx.permissions.has('lms.manage_exam');
  const typeFilter: Prisma.ExamWhereInput = query.type
    ? { type: query.type }
    : { type: { in: ['MIDTERM', 'FINAL', 'QUIZ'] } };
  const searchFilter: Prisma.ExamWhereInput = query.search ? { title: { contains: query.search, mode: 'insensitive' } } : {};
  if (!isStaff) {
    if (!ctx.permissions.has('lms.take_exam')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem đề thi');
    const student = await prisma.studentProfile.findUnique({ where: { userId: ctx.id }, select: { id: true } });
    if (!student) throw new AppError(403, 'FORBIDDEN', 'Tài khoản hiện tại không phải tài khoản học viên');
    const enrollments = await prisma.enrollment.findMany({
      where: { studentId: student.id, status: 'ACTIVE' },
      select: { classId: true },
    });
    const classIds = enrollments.map((item) => item.classId);
    const exams = await prisma.exam.findMany({
      where: { ...typeFilter, ...searchFilter, isPublished: true, classId: { in: classIds } },
      orderBy: [{ startsAt: 'desc' }, { createdAt: 'desc' }],
      take: 100,
      select: {
        id: true,
        classId: true,
        title: true,
        type: true,
        durationMinutes: true,
        startsAt: true,
        endsAt: true,
        isPublished: true,
        shuffleQuestions: true,
        shuffleOptions: true,
        class: { select: { code: true, name: true } },
        _count: { select: { examQuestions: true } },
        attempts: {
          where: { studentId: student.id },
          orderBy: { startedAt: 'desc' },
          take: 1,
          select: { id: true, startedAt: true, serverExpiresAt: true, submittedAt: true, autoSubmitted: true, totalScore: true, tabSwitchCount: true },
        },
      },
    });
    return exams.map((exam) => ({
      ...exam,
      _count: { questions: exam._count.examQuestions },
      attempts: exam.attempts.map((a) => ({ ...a, totalScore: a.totalScore === null ? null : Number(a.totalScore) })),
    }));
  }
  const classScope: Prisma.ClassWhereInput = ctx.permissions.has('system.manage')
    ? {}
    : {
      OR: [
        { mainTeacher: { userId: ctx.id } },
        { assistantTeacher: { userId: ctx.id } },
        ...(hasClassManagerScope(ctx, ctx.branchId ?? '') ? [{ branchId: ctx.branchId! }] : []),
      ],
    };
  const exams = await prisma.exam.findMany({
    where: { ...typeFilter, ...searchFilter, class: classScope },
    orderBy: [{ createdAt: 'desc' }],
    take: 100,
    select: {
      id: true,
      classId: true,
      title: true,
      type: true,
      durationMinutes: true,
      startsAt: true,
      endsAt: true,
      isPublished: true,
      shuffleQuestions: true,
      shuffleOptions: true,
      createdAt: true,
      class: { select: { code: true, name: true } },
      _count: { select: { examQuestions: true, attempts: true } },
      examQuestions: {
        orderBy: { orderNo: 'asc' },
        select: { points: true, question: { select: { id: true, prompt: true, skill: true, level: true, difficulty: true } } },
      },
    },
  });
  return exams;
}

export async function createExam(ctx: AuthContext, input: ExamCreateInput, req: Request) {
  if (!ctx.permissions.has('lms.manage_exam')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền tạo đề thi');
  const cls = await classForStaff(ctx, input.classId, 'lms.manage_exam');
  if (input.courseId) {
    const course = await prisma.course.findUnique({ where: { id: input.courseId }, select: { id: true } });
    if (!course) throw new AppError(400, 'VALIDATION_ERROR', 'Khóa học không tồn tại', [{ field: 'courseId', message: 'Không tìm thấy khóa học' }]);
  }
  const uniqueIds = [...new Set(input.questionIds)];
  if (uniqueIds.length !== input.questionIds.length) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Danh sách câu hỏi bị trùng', [{ field: 'questionIds', message: 'Không được chọn trùng câu hỏi' }]);
  }
  const questions = await prisma.questionBank.findMany({
    where: { id: { in: uniqueIds } },
    select: { id: true, status: true },
  });
  if (questions.length !== uniqueIds.length) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Có câu hỏi không tồn tại trong ngân hàng', [{ field: 'questionIds', message: 'Kiểm tra lại danh sách câu hỏi' }]);
  }
  const notPublished = questions.filter((item) => item.status !== 'PUBLISHED');
  if (notPublished.length > 0) {
    throw new AppError(400, 'QUESTION_NOT_PUBLISHED', 'Chỉ được đưa câu hỏi đã xuất bản vào đề thi');
  }
  const exam = await prisma.$transaction(async (tx) => {
    const row = await tx.exam.create({
      data: {
        courseId: input.courseId ?? null,
        classId: input.classId,
        title: input.title,
        type: input.type,
        durationMinutes: input.durationMinutes,
        shuffleQuestions: input.shuffleQuestions,
        shuffleOptions: input.shuffleOptions,
        startsAt: input.startsAt ? new Date(input.startsAt) : null,
        endsAt: input.endsAt ? new Date(input.endsAt) : null,
        isPublished: false,
        examQuestions: {
          create: input.questionIds.map((questionId, index) => ({
            questionId,
            orderNo: index + 1,
            points: input.points?.[index] ?? 1,
          })),
        },
      },
      select: { id: true, classId: true, title: true, type: true, durationMinutes: true, startsAt: true, endsAt: true, isPublished: true },
    });
    await auditInTx(tx, ctx.id, 'EXAM_CREATED', 'Exam', row.id, undefined, {
      classId: row.classId,
      title: row.title,
      type: row.type,
      questionCount: input.questionIds.length,
    }, metaFromRequest(req));
    return row;
  });
  return exam;
}

export async function updateExam(ctx: AuthContext, examId: string, input: ExamUpdateInput, req: Request) {
  const exam = await examForStaff(ctx, examId, 'lms.manage_exam');
  if (input.startsAt && input.endsAt && Date.parse(input.endsAt) <= Date.parse(input.startsAt)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Thời điểm kết thúc phải sau thời điểm mở', [{ field: 'endsAt', message: 'Chọn thời gian hợp lệ' }]);
  }
  if (input.isPublished === true) {
    const count = await prisma.examQuestion.count({ where: { examId } });
    if (count === 0) throw new AppError(400, 'EMPTY_EXAM', 'Đề thi cần ít nhất một câu hỏi trước khi xuất bản');
  }
  const before = {
    title: exam.title,
    durationMinutes: exam.durationMinutes,
    shuffleQuestions: exam.shuffleQuestions,
    shuffleOptions: exam.shuffleOptions,
    startsAt: exam.startsAt?.toISOString() ?? null,
    endsAt: exam.endsAt?.toISOString() ?? null,
    isPublished: exam.isPublished,
  };
  const saved = await prisma.$transaction(async (tx) => {
    const row = await tx.exam.update({
      where: { id: examId },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.durationMinutes !== undefined ? { durationMinutes: input.durationMinutes } : {}),
        ...(input.shuffleQuestions !== undefined ? { shuffleQuestions: input.shuffleQuestions } : {}),
        ...(input.shuffleOptions !== undefined ? { shuffleOptions: input.shuffleOptions } : {}),
        ...(input.startsAt !== undefined ? { startsAt: input.startsAt ? new Date(input.startsAt) : null } : {}),
        ...(input.endsAt !== undefined ? { endsAt: input.endsAt ? new Date(input.endsAt) : null } : {}),
        ...(input.isPublished !== undefined ? { isPublished: input.isPublished } : {}),
      },
      select: { id: true, classId: true, title: true, type: true, durationMinutes: true, shuffleQuestions: true, shuffleOptions: true, startsAt: true, endsAt: true, isPublished: true },
    });
    const action = input.isPublished === true && !exam.isPublished ? 'EXAM_PUBLISHED' : 'EXAM_UPDATED';
    await auditInTx(tx, ctx.id, action, 'Exam', examId, before, {
      title: row.title,
      durationMinutes: row.durationMinutes,
      shuffleQuestions: row.shuffleQuestions,
      shuffleOptions: row.shuffleOptions,
      startsAt: row.startsAt?.toISOString() ?? null,
      endsAt: row.endsAt?.toISOString() ?? null,
      isPublished: row.isPublished,
    }, metaFromRequest(req));
    return row;
  });
  return saved;
}

export async function deleteExam(ctx: AuthContext, examId: string, req: Request) {
  const exam = await examForStaff(ctx, examId, 'lms.manage_exam');
  const attempts = await prisma.examAttempt.count({ where: { examId } });
  if (attempts > 0) throw new AppError(409, 'EXAM_HAS_ATTEMPTS', 'Không thể xóa đề thi đã có lượt làm bài');
  await prisma.$transaction(async (tx) => {
    await tx.exam.delete({ where: { id: examId } });
    await auditInTx(tx, ctx.id, 'EXAM_DELETED', 'Exam', examId, { title: exam.title, classId: exam.classId }, undefined, metaFromRequest(req));
  });
  return { id: examId };
}

export async function startAttempt(ctx: AuthContext, examId: string, req: Request) {
  const exam = await prisma.exam.findUnique({
    where: { id: examId },
    select: {
      id: true,
      classId: true,
      type: true,
      isPublished: true,
      startsAt: true,
      endsAt: true,
      durationMinutes: true,
      shuffleQuestions: true,
      shuffleOptions: true,
      examQuestions: {
        orderBy: { orderNo: 'asc' },
        select: { questionId: true, points: true, question: { select: { id: true, status: true, optionsJson: true } } },
      },
    },
  });
  if (!exam || !exam.classId || !exam.isPublished || exam.type === 'PLACEMENT') {
    throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy đề thi đang mở');
  }
  const student = await activeStudentForClass(ctx, exam.classId);
  assertExamWindow(exam);
  const activeQuestions = exam.examQuestions.filter((item) => item.question.status === 'PUBLISHED');
  if (activeQuestions.length === 0) throw new AppError(409, 'EMPTY_EXAM', 'Đề thi chưa có câu hỏi đang xuất bản');

  try {
    const outcome = await prisma.$transaction(async (tx) => {
      const prior = await tx.examAttempt.findFirst({
        where: { examId, studentId: student.id },
        orderBy: { startedAt: 'desc' },
        select: { id: true, submittedAt: true },
      });
      if (prior) {
        if (prior.submittedAt) throw new AppError(409, 'ATTEMPT_ALREADY_SUBMITTED', 'Bạn đã hoàn thành đề thi này');
        return { resumed: true, id: prior.id };
      }
      const ordered = exam.shuffleQuestions ? shuffle(activeQuestions) : activeQuestions;
      const snapshot: AttemptQuestionSnapshot[] = ordered.map((item, index) => {
        const options = parseOptions(item.question.optionsJson);
        return {
          questionId: item.questionId,
          order: index + 1,
          points: Number(item.points),
          optionOrder: exam.shuffleOptions ? shuffle(options) : options,
          selectedAnswer: null,
        };
      });
      const startedAt = new Date();
      const serverExpiresAt = new Date(startedAt.getTime() + exam.durationMinutes * 60_000);
      const created = await tx.examAttempt.create({
        data: {
          examId,
          studentId: student.id,
          questionOrder: snapshot.map((item) => item.questionId),
          answersJson: snapshot as unknown as Prisma.InputJsonValue,
          startedAt,
          serverExpiresAt,
        },
        select: { id: true, examId: true, startedAt: true, serverExpiresAt: true, submittedAt: true, autoSubmitted: true, tabSwitchCount: true, totalScore: true, answersJson: true },
      });
      await auditInTx(tx, ctx.id, 'EXAM_ATTEMPT_STARTED', 'ExamAttempt', created.id, undefined, {
        examId,
        serverExpiresAt: serverExpiresAt.toISOString(),
        questionCount: snapshot.length,
      }, metaFromRequest(req));
      return { resumed: false, id: created.id };
    }, { isolationLevel: 'Serializable' });
    const attempt = await getAttempt(ctx, outcome.id, req);
    return { resumed: outcome.resumed, attempt };
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2034') {
      throw new AppError(409, 'ATTEMPT_CONFLICT', 'Lượt thi vừa thay đổi đồng thời, vui lòng tải lại');
    }
    throw error;
  }
}

export async function finalizeAttempt(attemptId: string, autoSubmitted: boolean, ctx: AuthContext, req: Request) {
  return prisma.$transaction(async (tx) => {
    const row = await tx.examAttempt.findUnique({
      where: { id: attemptId },
      select: {
        id: true,
        examId: true,
        studentId: true,
        submittedAt: true,
        autoSubmitted: true,
        totalScore: true,
        answersJson: true,
        student: { select: { userId: true } },
      },
    });
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy lượt thi');
    if (row.student.userId !== ctx.id) throw new AppError(403, 'FORBIDDEN', 'Lượt thi không thuộc tài khoản này');
    if (row.submittedAt) {
      return {
        id: row.id,
        examId: row.examId,
        submittedAt: row.submittedAt,
        autoSubmitted: row.autoSubmitted,
        totalScore: Number(row.totalScore ?? 0),
        maxScore: null as number | null,
      };
    }
    const snapshot = decodeSnapshot(row.answersJson);
    const questionIds = snapshot.map((item) => item.questionId);
    const questions = await tx.questionBank.findMany({
      where: { id: { in: questionIds } },
      select: { id: true, correctAnswer: true },
    });
    const answerKey = new Map(questions.map((q) => [q.id, q.correctAnswer]));
    let totalScore = 0;
    let maxScore = 0;
    let correctCount = 0;
    for (const item of snapshot) {
      maxScore += item.points;
      if (item.selectedAnswer !== null && item.selectedAnswer === answerKey.get(item.questionId)) {
        totalScore += item.points;
        correctCount += 1;
      }
    }
    totalScore = Math.round((totalScore + Number.EPSILON) * 100) / 100;
    const now = new Date();
    const saved = await tx.examAttempt.update({
      where: { id: attemptId },
      data: { submittedAt: now, autoSubmitted, totalScore },
      select: { id: true, examId: true, submittedAt: true, autoSubmitted: true, totalScore: true },
    });
    await auditInTx(tx, ctx.id, autoSubmitted ? 'EXAM_ATTEMPT_AUTO_SUBMITTED' : 'EXAM_ATTEMPT_SUBMITTED', 'ExamAttempt', attemptId, undefined, {
      examId: saved.examId,
      totalScore: Number(saved.totalScore),
      maxScore,
      correctCount,
      totalQuestions: snapshot.length,
      autoSubmitted,
    }, metaFromRequest(req));
    return {
      id: saved.id,
      examId: saved.examId,
      submittedAt: saved.submittedAt,
      autoSubmitted: saved.autoSubmitted,
      totalScore: Number(saved.totalScore),
      maxScore,
      correctCount,
      totalQuestions: snapshot.length,
    };
  });
}

export async function getAttempt(ctx: AuthContext, attemptId: string, req: Request) {
  const row = await prisma.examAttempt.findUnique({
    where: { id: attemptId },
    select: {
      id: true,
      examId: true,
      studentId: true,
      startedAt: true,
      serverExpiresAt: true,
      submittedAt: true,
      autoSubmitted: true,
      tabSwitchCount: true,
      totalScore: true,
      answersJson: true,
      proctorEvents: true,
      student: { select: { userId: true, studentCode: true, user: { select: { fullName: true } } } },
      exam: {
        select: {
          id: true,
          classId: true,
          title: true,
          type: true,
          durationMinutes: true,
          isPublished: true,
          startsAt: true,
          endsAt: true,
          class: {
            select: {
              branchId: true,
              mainTeacher: { select: { userId: true } },
              assistantTeacher: { select: { userId: true } },
            },
          },
        },
      },
    },
  });
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy lượt thi');
  const isOwner = row.student.userId === ctx.id;
  if (!isOwner) {
    if (!ctx.permissions.has('lms.manage_exam')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem lượt thi này');
    if (!row.exam.classId || !row.exam.class) throw new AppError(403, 'FORBIDDEN', 'Đề thi không thuộc lớp học');
    assertStaffClass(ctx, toStaffRow(row.exam.class), 'lms.manage_exam');
    const snapshot = decodeSnapshot(row.answersJson);
    return {
      id: row.id,
      examId: row.examId,
      examTitle: row.exam.title,
      student: { id: row.studentId, studentCode: row.student.studentCode, fullName: row.student.user.fullName },
      startedAt: row.startedAt,
      serverExpiresAt: row.serverExpiresAt,
      submittedAt: row.submittedAt,
      autoSubmitted: row.autoSubmitted,
      tabSwitchCount: row.tabSwitchCount,
      proctorEvents: Array.isArray(row.proctorEvents) ? row.proctorEvents : [],
      totalScore: row.totalScore === null ? null : Number(row.totalScore),
      answeredCount: snapshot.filter((item) => item.selectedAnswer !== null).length,
      totalQuestions: snapshot.length,
    };
  }
  if (!row.exam.classId) throw new AppError(403, 'FORBIDDEN', 'Đề thi không thuộc lớp học');
  await activeStudentForClass(ctx, row.exam.classId);
  if (!row.submittedAt && Date.now() > row.serverExpiresAt.getTime() + SUBMIT_GRACE_MS) {
    await finalizeAttempt(row.id, true, ctx, req);
    const finalized = await prisma.examAttempt.findUniqueOrThrow({
      where: { id: attemptId },
      select: { id: true, examId: true, startedAt: true, serverExpiresAt: true, submittedAt: true, autoSubmitted: true, tabSwitchCount: true, totalScore: true, answersJson: true },
    });
    return { ...attemptView(finalized), examTitle: row.exam.title, durationMinutes: row.exam.durationMinutes };
  }
  const snapshot = decodeSnapshot(row.answersJson);
  const questions = await prisma.questionBank.findMany({
    where: { id: { in: snapshot.map((item) => item.questionId) } },
    select: { id: true, skill: true, level: true, difficulty: true, prompt: true, audioUrl: true, optionsJson: true },
  });
  const questionMap = new Map(questions.map((q) => [q.id, q]));
  const orderedQuestions = snapshot
    .map((item) => {
      const q = questionMap.get(item.questionId);
      return q ? sanitizeQuestionForStudent(q, item) : null;
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);
  return {
    ...attemptView(row),
    examTitle: row.exam.title,
    durationMinutes: row.exam.durationMinutes,
    questions: orderedQuestions,
  };
}

export async function saveAnswers(ctx: AuthContext, attemptId: string, input: SaveAnswersInput, req: Request) {
  const current = await prisma.examAttempt.findUnique({
    where: { id: attemptId },
    select: {
      id: true,
      examId: true,
      studentId: true,
      startedAt: true,
      serverExpiresAt: true,
      submittedAt: true,
      autoSubmitted: true,
      tabSwitchCount: true,
      totalScore: true,
      answersJson: true,
      student: { select: { userId: true } },
    },
  });
  if (!current) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy lượt thi');
  if (current.student.userId !== ctx.id) throw new AppError(403, 'FORBIDDEN', 'Lượt thi không thuộc tài khoản này');
  if (current.submittedAt) throw new AppError(409, 'ATTEMPT_ALREADY_SUBMITTED', 'Lượt thi đã được nộp');
  const now = Date.now();
  if (now > current.serverExpiresAt.getTime() + SUBMIT_GRACE_MS) {
    await finalizeAttempt(attemptId, true, ctx, req);
    throw new AppError(409, 'ATTEMPT_EXPIRED', 'Thời gian làm bài đã hết; bài đã được tự động nộp');
  }
  if (now > current.serverExpiresAt.getTime()) {
    await finalizeAttempt(attemptId, true, ctx, req);
    throw new AppError(409, 'ATTEMPT_EXPIRED', 'Thời gian làm bài đã hết; bài đã được tự động nộp');
  }
  const snapshot = decodeSnapshot(current.answersJson);
  const byId = new Map(snapshot.map((item) => [item.questionId, item]));
  const seen = new Set<string>();
  for (const entry of input.answers) {
    if (seen.has(entry.questionId)) throw new AppError(400, 'VALIDATION_ERROR', 'Câu trả lời bị trùng', [{ field: 'answers', message: 'Mỗi câu chỉ gửi một đáp án' }]);
    seen.add(entry.questionId);
    const target = byId.get(entry.questionId);
    if (!target) throw new AppError(400, 'VALIDATION_ERROR', 'Câu hỏi không thuộc lượt thi này', [{ field: 'answers', message: 'Câu hỏi không hợp lệ' }]);
    if (entry.answer && !target.optionOrder.includes(entry.answer)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Đáp án không thuộc các lựa chọn của câu hỏi', [{ field: 'answers', message: 'Đáp án không hợp lệ' }]);
    }
    target.selectedAnswer = entry.answer || null;
  }
  const saved = await prisma.$transaction(async (tx) => {
    const row = await tx.examAttempt.update({
      where: { id: attemptId },
      data: { answersJson: snapshot as unknown as Prisma.InputJsonValue },
      select: { id: true, examId: true, startedAt: true, serverExpiresAt: true, submittedAt: true, autoSubmitted: true, tabSwitchCount: true, totalScore: true, answersJson: true },
    });
    await auditInTx(tx, ctx.id, 'EXAM_ANSWERS_SAVED', 'ExamAttempt', attemptId, undefined, {
      examId: row.examId,
      answeredCount: snapshot.filter((item) => item.selectedAnswer !== null).length,
      totalQuestions: snapshot.length,
    }, metaFromRequest(req));
    return row;
  });
  return attemptView(saved);
}

export async function submitAttempt(ctx: AuthContext, attemptId: string, req: Request) {
  const row = await prisma.examAttempt.findUnique({
    where: { id: attemptId },
    select: { id: true, student: { select: { userId: true } }, serverExpiresAt: true, submittedAt: true },
  });
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy lượt thi');
  if (row.student.userId !== ctx.id) throw new AppError(403, 'FORBIDDEN', 'Lượt thi không thuộc tài khoản này');
  if (row.submittedAt) {
    return finalizeAttempt(attemptId, false, ctx, req);
  }
  const auto = Date.now() > row.serverExpiresAt.getTime();
  return finalizeAttempt(attemptId, auto, ctx, req);
}

export async function logProctorEvent(ctx: AuthContext, attemptId: string, input: ProctorEventInput, req: Request) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      return await logProctorEventOnce(ctx, attemptId, input, req);
    } catch (error) {
      const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
      if ((code === 'P2034' || code === 'P2002') && attempt < 3) continue;
      if (code === 'P2034') throw new AppError(409, 'PROCTOR_CONFLICT', 'Sự kiện giám thị vừa thay đổi đồng thời, vui lòng thử lại');
      throw error;
    }
  }
  throw new AppError(409, 'PROCTOR_CONFLICT', 'Sự kiện giám thị vừa thay đổi đồng thời, vui lòng thử lại');
}

async function logProctorEventOnce(ctx: AuthContext, attemptId: string, input: ProctorEventInput, req: Request) {
  const result = await prisma.$transaction(async (tx) => {
    const row = await tx.examAttempt.findUnique({
      where: { id: attemptId },
      select: {
        id: true,
        submittedAt: true,
        serverExpiresAt: true,
        tabSwitchCount: true,
        proctorEvents: true,
        student: { select: { userId: true } },
      },
    });
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy lượt thi');
    if (row.student.userId !== ctx.id) throw new AppError(403, 'FORBIDDEN', 'Lượt thi không thuộc tài khoản này');
    if (row.submittedAt || Date.now() > row.serverExpiresAt.getTime() + SUBMIT_GRACE_MS) {
      return { tabSwitchCount: row.tabSwitchCount, recorded: false };
    }
    const existing = Array.isArray(row.proctorEvents)
      ? row.proctorEvents.filter((item): item is Prisma.JsonObject => Boolean(item && typeof item === 'object' && !Array.isArray(item)))
      : [];
    const event = { type: input.event, at: new Date().toISOString() };
    const nextEvents = [...existing, event];
    while (nextEvents.length > PROCTOR_EVENT_LIMIT) nextEvents.shift();
    const updated = await tx.examAttempt.update({
      where: { id: attemptId },
      data: {
        tabSwitchCount: { increment: 1 },
        proctorEvents: nextEvents as unknown as Prisma.InputJsonValue,
      },
      select: { tabSwitchCount: true },
    });
    await auditInTx(tx, ctx.id, 'EXAM_PROCTOR_EVENT', 'ExamAttempt', attemptId, undefined, {
      type: input.event,
      tabSwitchCount: updated.tabSwitchCount,
    }, metaFromRequest(req));
    return { tabSwitchCount: updated.tabSwitchCount, recorded: true };
  }, { isolationLevel: 'Serializable' });
  return result;
}

export async function questionAudioFor(ctx: AuthContext, fileName: string) {
  if (!/^[0-9a-f-]{36}\.(mp3|wav)$/i.test(fileName)) {
    throw new AppError(400, 'INVALID_FILE_PATH', 'Tên tệp audio không hợp lệ');
  }
  const audioUrl = `/api/lms/question-audio/${fileName}`;
  const question = await prisma.questionBank.findFirst({
    where: { audioUrl },
    select: {
      id: true,
      status: true,
      examQuestions: {
        select: {
          exam: {
            select: {
              id: true,
              type: true,
              isPublished: true,
              classId: true,
              startsAt: true,
              endsAt: true,
              class: {
                select: {
                  branchId: true,
                  mainTeacher: { select: { userId: true } },
                  assistantTeacher: { select: { userId: true } },
                },
              },
            },
          },
        },
      },
    },
  });
  if (!question) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy tệp audio');
  if (ctx.permissions.has('system.manage')) {
    return { storagePath: `exam-audio/${fileName}`, mimeType: fileName.endsWith('.wav') ? 'audio/wav' : 'audio/mpeg' };
  }
  if (ctx.permissions.has('lms.manage_exam')) {
    for (const link of question.examQuestions) {
      const exam = link.exam;
      if (exam.classId && exam.class) {
        try {
          assertStaffClass(ctx, toStaffRow(exam.class), 'lms.manage_exam');
          return { storagePath: `exam-audio/${fileName}`, mimeType: fileName.endsWith('.wav') ? 'audio/wav' : 'audio/mpeg' };
        } catch {
          // Thử đề thi khác mà câu hỏi có thể gắn vào.
        }
      }
    }
  }
  const student = await prisma.studentProfile.findUnique({ where: { userId: ctx.id }, select: { id: true } });
  if (!student) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền nghe tệp audio này');
  const now = new Date();
  for (const link of question.examQuestions) {
    const exam = link.exam;
    if (exam.type === 'PLACEMENT' || !exam.isPublished || !exam.classId) continue;
    if (exam.startsAt && exam.startsAt > now) continue;
    if (exam.endsAt && exam.endsAt < now) continue;
    const attempt = await prisma.examAttempt.findFirst({
      where: {
        examId: exam.id,
        studentId: student.id,
        submittedAt: null,
        serverExpiresAt: { gte: now },
      },
      select: { id: true },
    });
    if (!attempt) continue;
    const enrollment = await prisma.enrollment.findFirst({
      where: { studentId: student.id, classId: exam.classId, status: 'ACTIVE' },
      select: { id: true },
    });
    if (!enrollment) continue;
    return { storagePath: `exam-audio/${fileName}`, mimeType: fileName.endsWith('.wav') ? 'audio/wav' : 'audio/mpeg' };
  }
  throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền nghe tệp audio này');
}

export async function listAttemptsForExam(ctx: AuthContext, examId: string) {
  await examForStaff(ctx, examId, 'lms.manage_exam');
  const attempts = await prisma.examAttempt.findMany({
    where: { examId },
    orderBy: { startedAt: 'desc' },
    take: 200,
    select: {
      id: true,
      startedAt: true,
      serverExpiresAt: true,
      submittedAt: true,
      autoSubmitted: true,
      tabSwitchCount: true,
      totalScore: true,
      student: { select: { id: true, studentCode: true, user: { select: { fullName: true } } } },
    },
  });
  return attempts.map((row) => ({
    ...row,
    totalScore: row.totalScore === null ? null : Number(row.totalScore),
  }));
}
