import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import type { AuthContext } from '../../middlewares/auth';
import { AppError } from '../../utils/apiResponse';
import { requestAiJson } from '../../utils/aiClient';
import { writingRubricSchema, type WritingRubric } from './ai.schema';

function assertTeacherScope(ctx: AuthContext, row: { branchId: string; mainTeacherUserId: string; assistantTeacherUserId: string | null }) {
  if (ctx.permissions.has('system.manage')) return;
  const isTeacher = ctx.permissions.has('lms.grade') && (ctx.id === row.mainTeacherUserId || ctx.id === row.assistantTeacherUserId);
  const isManager = ctx.permissions.has('lms.grade') && ctx.permissions.has('class.manage') && ctx.branchId === row.branchId;
  if (!isTeacher && !isManager) throw new AppError(403, 'FORBIDDEN', 'Chỉ giảng viên phụ trách hoặc quản lý đúng chi nhánh mới được chấm nháp bài này');
}

export async function draftWritingFeedback(ctx: AuthContext, submissionId: string) {
  if (!ctx.permissions.has('lms.grade') && !ctx.permissions.has('system.manage')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền dùng trợ lý chấm Writing');
  const submission = await prisma.submission.findUnique({
    where: { id: submissionId },
    select: {
      id: true,
      textAnswer: true,
      aiDraftFeedback: true,
      score: true,
      teacherFeedback: true,
      assignment: { select: { title: true, description: true, skill: true, maxScore: true, class: { select: { branchId: true, mainTeacher: { select: { userId: true } }, assistantTeacher: { select: { userId: true } } } } } },
    },
  });
  if (!submission) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy bài nộp');
  assertTeacherScope(ctx, {
    branchId: submission.assignment.class.branchId,
    mainTeacherUserId: submission.assignment.class.mainTeacher.userId,
    assistantTeacherUserId: submission.assignment.class.assistantTeacher?.userId ?? null,
  });
  if (submission.assignment.skill !== 'WRITING') throw new AppError(400, 'INVALID_SKILL', 'Trợ lý AI chỉ chấm nháp bài tập Writing');
  const answer = submission.textAnswer?.trim();
  if (!answer || answer.length < 30) throw new AppError(400, 'WRITING_TOO_SHORT', 'Bài viết cần có ít nhất 30 ký tự để chấm nháp');
  const fallback: WritingRubric = {
    taskResponse: { score: 0, feedback: 'Chưa thể đánh giá mức độ đáp ứng đề bài. Vui lòng giảng viên xem xét trực tiếp.' },
    coherence: { score: 0, feedback: 'Chưa thể đánh giá tính mạch lạc. Vui lòng giảng viên xem xét trực tiếp.' },
    vocabulary: { score: 0, feedback: 'Chưa thể đánh giá vốn từ. Vui lòng giảng viên xem xét trực tiếp.' },
    grammar: { score: 0, feedback: 'Chưa thể đánh giá ngữ pháp. Vui lòng giảng viên xem xét trực tiếp.' },
    corrections: [],
    overallFeedback: 'Đây là bản nháp tham khảo, không phải điểm chính thức. Giảng viên cần đọc và duyệt trước khi chấm.',
  };
  const result = await requestAiJson({
    feature: 'WRITING_DRAFT',
    userId: ctx.id,
    timeoutMs: 25000,
    system: 'Bạn là trợ lý góp ý bài viết tiếng Anh cho giảng viên. Chỉ tạo bản nháp để giảng viên duyệt, không khẳng định điểm chính thức. Trả JSON đúng schema: taskResponse, coherence, vocabulary, grammar; mỗi tiêu chí có score 0..9 và feedback tiếng Việt; corrections là các lỗi cụ thể original/suggested/reason; overallFeedback tiếng Việt. Không chấm cao chỉ để khuyến khích.',
    prompt: `BÀI TẬP: ${submission.assignment.title}\nYÊU CẦU: ${submission.assignment.description}\nTHANG ĐIỂM TỐI ĐA: ${Number(submission.assignment.maxScore)}\n\nBÀI VIẾT CỦA HỌC VIÊN:\n${answer.slice(0, 18000)}`,
    fallback,
    schema: writingRubricSchema,
  });
  const draft = result.data;
  const average = Math.round(((draft.taskResponse.score + draft.coherence.score + draft.vocabulary.score + draft.grammar.score) / 4) * 100) / 100;
  const stored = {
    status: 'DRAFT',
    modelGenerated: result.ok,
    generatedAt: new Date().toISOString(),
    rubric: draft,
    suggestedOverallScore: average,
    note: 'Bản nháp AI chưa được duyệt; không làm thay đổi điểm hoặc nhận xét chính thức.',
  } satisfies Prisma.InputJsonObject;
  const updated = await prisma.submission.update({
    where: { id: submissionId },
    data: { aiDraftFeedback: stored },
    select: { id: true, aiDraftFeedback: true, score: true, teacherFeedback: true },
  });
  await prisma.auditLog.create({
    data: {
      actorId: ctx.id,
      action: 'AI_WRITING_DRAFT_CREATED',
      entity: 'Submission',
      entityId: submissionId,
      beforeJson: { score: submission.score === null ? null : Number(submission.score), teacherFeedback: submission.teacherFeedback },
      afterJson: { draftStatus: 'DRAFT', modelGenerated: result.ok, scoreChanged: false },
    },
  });
  return { ...updated, aiDraftFeedback: stored, score: updated.score?.toString() ?? null, teacherFeedback: updated.teacherFeedback };
}
