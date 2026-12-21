import { z } from 'zod';

const uuid = z.string().uuid();
export const gradeListQuerySchema = z.object({ enrollmentId: uuid.optional(), classId: uuid.optional() });
export const gradeInputSchema = z.object({
  period: z.string().trim().min(1).max(80).regex(/^[^:]+$/, 'Tên kỳ không được chứa dấu hai chấm'),
  listening: z.coerce.number().min(0).max(10),
  speaking: z.coerce.number().min(0).max(10),
  reading: z.coerce.number().min(0).max(10),
  writing: z.coerce.number().min(0).max(10),
  weights: z.object({
    listening: z.coerce.number().positive().max(100),
    speaking: z.coerce.number().positive().max(100),
    reading: z.coerce.number().positive().max(100),
    writing: z.coerce.number().positive().max(100),
  }).refine((v) => Math.abs(v.listening + v.speaking + v.reading + v.writing - 100) < 0.001, 'Tổng trọng số bốn kỹ năng phải bằng 100%'),
  midterm: z.coerce.number().min(0).max(10),
  final: z.coerce.number().min(0).max(10),
  participation: z.coerce.number().min(0).max(10),
  remark: z.string().trim().max(2000).nullable().optional(),
});
export const communicationInputSchema = z.object({ period: z.string().trim().min(1).max(80).regex(/^[^:]+$/, 'Tên kỳ không được chứa dấu hai chấm'), summary: z.string().trim().min(1).max(5000) });
export type GradeInput = z.infer<typeof gradeInputSchema>;
export type GradeListQuery = z.infer<typeof gradeListQuerySchema>;
export type CommunicationInput = z.infer<typeof communicationInputSchema>;
