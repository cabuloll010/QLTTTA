import { z } from 'zod';

export const knowledgeListSchema = z.object({ search: z.string().trim().max(100).optional(), category: z.string().trim().max(40).optional(), page: z.coerce.number().int().positive().default(1), limit: z.coerce.number().int().positive().max(100).default(20) });
export const knowledgeCreateSchema = z.object({ title: z.string().trim().min(2).max(200), category: z.enum(['POLICY', 'COURSE', 'FAQ', 'SCHEDULE']), content: z.string().trim().min(10).max(20000), isActive: z.boolean().default(true) });
export const knowledgeUpdateSchema = knowledgeCreateSchema.partial().refine((value) => Object.keys(value).length > 0, 'Cần có ít nhất một trường để cập nhật');
export const knowledgeIdSchema = z.object({ documentId: z.string().uuid() });
export const chatSchema = z.object({ question: z.string().trim().min(3).max(2000) });
export const textToSqlSchema = z.object({ question: z.string().trim().min(5).max(1000) });
export const writingDraftSchema = z.object({ submissionId: z.string().uuid() });
export const writingRubricSchema = z.object({
  taskResponse: z.object({ score: z.number().min(0).max(9).finite(), feedback: z.string().min(1).max(2000) }),
  coherence: z.object({ score: z.number().min(0).max(9).finite(), feedback: z.string().min(1).max(2000) }),
  vocabulary: z.object({ score: z.number().min(0).max(9).finite(), feedback: z.string().min(1).max(2000) }),
  grammar: z.object({ score: z.number().min(0).max(9).finite(), feedback: z.string().min(1).max(2000) }),
  corrections: z.array(z.object({ original: z.string().min(1).max(1000), suggested: z.string().min(1).max(1000), reason: z.string().min(1).max(1000) })).max(30),
  overallFeedback: z.string().min(1).max(4000),
});
export const questionGenSchema = z.object({ courseId: z.string().uuid().nullable().optional(), skill: z.enum(['LISTENING', 'READING', 'WRITING', 'SPEAKING', 'GRAMMAR', 'VOCAB']), level: z.string().trim().min(1).max(32), difficulty: z.number().int().min(1).max(5).default(2), topic: z.string().trim().min(3).max(500), count: z.number().int().min(1).max(20).default(5) });
export const generatedQuestionSchema = z.object({ prompt: z.string().min(1).max(10000), options: z.array(z.string().min(1).max(2000)).min(2).max(8), correctAnswer: z.string().min(1).max(2000), explanation: z.string().max(5000).default('') }).superRefine((question, ctx) => { if (!question.options.includes(question.correctAnswer)) ctx.addIssue({ code: 'custom', path: ['correctAnswer'], message: 'Đáp án đúng phải nằm trong danh sách lựa chọn' }); });
export const questionGenResponseSchema = z.object({ questions: z.array(generatedQuestionSchema).min(1).max(20) });

export type KnowledgeListQuery = z.infer<typeof knowledgeListSchema>;
export type KnowledgeCreateInput = z.infer<typeof knowledgeCreateSchema>;
export type KnowledgeUpdateInput = z.infer<typeof knowledgeUpdateSchema>;
export type WritingRubric = z.infer<typeof writingRubricSchema>;
export type QuestionGenInput = z.infer<typeof questionGenSchema>;
export type GeneratedQuestion = z.infer<typeof generatedQuestionSchema>;
