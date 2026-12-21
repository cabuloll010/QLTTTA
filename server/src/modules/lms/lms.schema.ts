import { z } from 'zod';

const uuid = z.string().uuid();
const title = z.string().trim().min(1, 'Tiêu đề không được để trống').max(160);
const textAnswer = z.string().trim().max(20000).nullable().optional();

export const sessionParamsSchema = z.object({ sessionId: uuid });
export const assignmentParamsSchema = z.object({ assignmentId: uuid });
export const materialParamsSchema = z.object({ materialId: uuid });
export const submissionParamsSchema = z.object({ submissionId: uuid });

export const sessionListQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
});

export const createMaterialSchema = z.object({
  sessionId: uuid,
  title,
});
export const materialListQuerySchema = z.object({ sessionId: uuid.optional() });

export const createAssignmentSchema = z.object({
  classId: uuid,
  title,
  skill: z.enum(['LISTENING', 'READING', 'WRITING', 'SPEAKING', 'GRAMMAR', 'VOCAB']).default('WRITING'),
  description: z.string().trim().min(1).max(10000),
  dueAt: z.string().datetime({ offset: true }),
  maxScore: z.coerce.number().positive().max(100).default(10),
});
export const updateAssignmentSchema = z.object({
  title: title.optional(),
  skill: z.enum(['LISTENING', 'READING', 'WRITING', 'SPEAKING', 'GRAMMAR', 'VOCAB']).optional(),
  description: z.string().trim().min(1).max(10000).optional(),
  dueAt: z.string().datetime({ offset: true }).optional(),
  maxScore: z.coerce.number().positive().max(100).optional(),
}).refine((value) => Object.keys(value).length > 0, { message: 'Cần có ít nhất một trường để cập nhật' });

export const submitAssignmentSchema = z.object({
  textAnswer,
});
export const gradeSubmissionSchema = z.object({
  score: z.coerce.number().min(0).max(100),
  teacherFeedback: z.string().trim().max(10000).nullable().optional(),
});

export type CreateMaterialInput = z.infer<typeof createMaterialSchema>;
export type CreateAssignmentInput = z.infer<typeof createAssignmentSchema>;
export type UpdateAssignmentInput = z.infer<typeof updateAssignmentSchema>;
export type SubmitAssignmentInput = z.infer<typeof submitAssignmentSchema>;
export type GradeSubmissionInput = z.infer<typeof gradeSubmissionSchema>;
