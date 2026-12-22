import { z } from 'zod';

export const knowledgeListSchema = z.object({ search: z.string().trim().max(100).optional(), category: z.string().trim().max(40).optional(), page: z.coerce.number().int().positive().default(1), limit: z.coerce.number().int().positive().max(100).default(20) });
export const knowledgeCreateSchema = z.object({ title: z.string().trim().min(2).max(200), category: z.enum(['POLICY', 'COURSE', 'FAQ', 'SCHEDULE']), content: z.string().trim().min(10).max(20000), isActive: z.boolean().default(true) });
export const knowledgeUpdateSchema = knowledgeCreateSchema.partial().refine((value) => Object.keys(value).length > 0, 'Cần có ít nhất một trường để cập nhật');
export const knowledgeIdSchema = z.object({ documentId: z.string().uuid() });
export const chatSchema = z.object({ question: z.string().trim().min(3).max(2000) });
export const textToSqlSchema = z.object({ question: z.string().trim().min(5).max(1000) });

export type KnowledgeListQuery = z.infer<typeof knowledgeListSchema>;
export type KnowledgeCreateInput = z.infer<typeof knowledgeCreateSchema>;
export type KnowledgeUpdateInput = z.infer<typeof knowledgeUpdateSchema>;
