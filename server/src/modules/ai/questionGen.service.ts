import type { Request } from 'express';
import { prisma } from '../../config/prisma';
import type { AuthContext } from '../../middlewares/auth';
import { AppError } from '../../utils/apiResponse';
import { requestAiJson } from '../../utils/aiClient';
import { metaFromRequest } from '../audit/audit.service';
import { questionGenResponseSchema, type GeneratedQuestion, type QuestionGenInput } from './ai.schema';

function assertCanGenerate(ctx: AuthContext) {
  if (!ctx.permissions.has('lms.manage_exam') && !ctx.permissions.has('ai.question_gen') && !ctx.permissions.has('system.manage')) {
    throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền sinh câu hỏi AI');
  }
}

export async function generateQuestions(ctx: AuthContext, input: QuestionGenInput, req: Request) {
  assertCanGenerate(ctx);
  if (input.courseId) {
    const course = await prisma.course.findUnique({ where: { id: input.courseId }, select: { id: true, name: true, levelFrom: true, levelTo: true } });
    if (!course) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy khóa học cho ngân hàng câu hỏi');
  }
  const fallback = { questions: [] as GeneratedQuestion[] };
  const result = await requestAiJson({
    feature: 'QUESTION_GEN',
    userId: ctx.id,
    timeoutMs: 25000,
    system: 'Bạn là giáo viên tiếng Anh thiết kế câu hỏi trắc nghiệm chất lượng cho trung tâm Meridian. Trả JSON đúng schema gồm questions: mảng mỗi câu có prompt, options (2-8 lựa chọn duy nhất), correctAnswer phải trùng đúng một option, explanation bằng tiếng Việt. Không thêm đáp án ngoài options. Câu hỏi phải rõ ràng, không mơ hồ, phù hợp trình độ.',
    prompt: `Kỹ năng: ${input.skill}\nTrình độ: ${input.level}\nĐộ khó: ${input.difficulty}/5\nChủ đề: ${input.topic}\nSố câu cần sinh: ${input.count}\n${input.courseId ? `Khóa học ID: ${input.courseId}` : ''}\nHãy sinh đúng ${input.count} câu hỏi trắc nghiệm dạng JSON.`,
    fallback,
    schema: questionGenResponseSchema,
  });
  if (!result.ok || result.data.questions.length === 0) {
    return { generated: 0, questions: [] as Array<Record<string, unknown>>, message: result.ok ? 'AI chưa trả về câu hỏi phù hợp nào.' : 'AI chưa được cấu hình hoặc trả dữ liệu không đúng định dạng. Bạn có thể tạo câu hỏi thủ công.' };
  }
  const normalized = result.data.questions.slice(0, input.count).map((question) => ({
    ...question,
    options: Array.from(new Set(question.options.map((option) => option.trim()).filter(Boolean))),
  })).filter((question) => question.options.length >= 2 && question.options.includes(question.correctAnswer.trim()));
  if (normalized.length === 0) return { generated: 0, questions: [] as Array<Record<string, unknown>>, message: 'AI trả câu hỏi không hợp lệ; chưa lưu vào ngân hàng.' };
  const created = await prisma.$transaction(async (tx) => {
    const rows = [];
    for (const question of normalized) {
      const row = await tx.questionBank.create({
        data: {
          courseId: input.courseId ?? null,
          skill: input.skill,
          level: input.level,
          difficulty: input.difficulty,
          prompt: question.prompt.trim(),
          optionsJson: question.options,
          correctAnswer: question.correctAnswer.trim(),
          explanation: question.explanation.trim() || null,
          status: 'DRAFT',
          aiGenerated: true,
        },
        select: { id: true, courseId: true, skill: true, level: true, difficulty: true, prompt: true, optionsJson: true, correctAnswer: true, explanation: true, status: true, aiGenerated: true, createdAt: true },
      });
      rows.push(row);
    }
    await tx.auditLog.create({
      data: {
        actorId: ctx.id,
        action: 'AI_QUESTION_BANK_GENERATED',
        entity: 'QuestionBank',
        entityId: rows[0]?.id ?? null,
        afterJson: { count: rows.length, status: 'DRAFT', skill: input.skill, level: input.level, topic: input.topic, questionIds: rows.map((row) => row.id) },
        ...metaFromRequest(req),
      },
    });
    return rows;
  });
  return { generated: created.length, questions: created, message: `Đã sinh ${created.length} câu hỏi ở trạng thái Nháp. Giảng viên cần rà soát và duyệt trước khi đưa vào đề thi.` };
}
