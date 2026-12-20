import { z } from 'zod';

export const COURSE_TRACKS = ['COMMUNICATION', 'TOEIC', 'IELTS', 'KIDS', 'BUSINESS'] as const;

const emptyToUndefined = (value: unknown) => (value === '' ? undefined : value);

const courseCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9-]{2,20}$/, 'Mã khóa chỉ gồm chữ không dấu, số và dấu gạch ngang');

const levelText = z.string().trim().min(1, 'Trình độ không được để trống').max(20, 'Trình độ quá dài');
const money = z.number().min(0, 'Học phí không được âm').max(1_000_000_000, 'Học phí quá lớn');

export const courseListQuerySchema = z.object({
  q: z.preprocess(emptyToUndefined, z.string().trim().max(100).optional()),
  track: z.preprocess(emptyToUndefined, z.enum(COURSE_TRACKS).optional()),
  status: z.preprocess(emptyToUndefined, z.enum(['active', 'inactive']).optional()),
});

export const createCourseSchema = z.object({
  code: courseCode,
  name: z.string().trim().min(2, 'Tên khóa học quá ngắn').max(120, 'Tên khóa học quá dài'),
  track: z.enum(COURSE_TRACKS, { message: 'Dòng khóa học không hợp lệ' }),
  levelFrom: levelText,
  levelTo: levelText,
  totalSessions: z.number().int('Số buổi phải là số nguyên').min(1, 'Khóa học tối thiểu 1 buổi').max(200, 'Khóa học tối đa 200 buổi'),
  durationMinutes: z.number().int().min(30, 'Thời lượng buổi tối thiểu 30 phút').max(240, 'Thời lượng buổi tối đa 240 phút').default(90),
  tuitionFee: money,
  minPassScore: z.number().min(0).max(10).default(5),
  minAttendance: z.number().min(0).max(100).default(80),
  description: z.string().trim().max(1000, 'Mô tả quá dài').optional(),
});

/** Cập nhật khóa: không cho đổi mã; totalSessions/trình độ sẽ bị chặn ở service nếu khóa đang có lớp. */
export const updateCourseSchema = z
  .object({
    name: z.string().trim().min(2, 'Tên khóa học quá ngắn').max(120, 'Tên khóa học quá dài').optional(),
    track: z.enum(COURSE_TRACKS, { message: 'Dòng khóa học không hợp lệ' }).optional(),
    levelFrom: levelText.optional(),
    levelTo: levelText.optional(),
    totalSessions: z.number().int('Số buổi phải là số nguyên').min(1, 'Khóa học tối thiểu 1 buổi').max(200, 'Khóa học tối đa 200 buổi').optional(),
    durationMinutes: z.number().int().min(30).max(240).optional(),
    tuitionFee: money.optional(),
    minPassScore: z.number().min(0).max(10).optional(),
    minAttendance: z.number().min(0).max(100).optional(),
    description: z.string().trim().max(1000, 'Mô tả quá dài').nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'Cần ít nhất một trường để cập nhật' });

export const createLessonPlanSchema = z.object({
  title: z.string().trim().min(2, 'Tiêu đề buổi học quá ngắn').max(200, 'Tiêu đề buổi học quá dài'),
  objectives: z.string().trim().max(1000, 'Mục tiêu quá dài').optional(),
  content: z.string().trim().max(3000, 'Nội dung quá dài').optional(),
  orderNo: z.number().int().min(1, 'Thứ tự buổi phải từ 1 trở lên').optional(),
});

export const updateLessonPlanSchema = z
  .object({
    title: z.string().trim().min(2, 'Tiêu đề buổi học quá ngắn').max(200, 'Tiêu đề buổi học quá dài').optional(),
    objectives: z.string().trim().max(1000, 'Mục tiêu quá dài').nullable().optional(),
    content: z.string().trim().max(3000, 'Nội dung quá dài').nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'Cần ít nhất một trường để cập nhật' });

export const reorderLessonPlansSchema = z.object({
  /** Danh sách id đề cương theo đúng thứ tự mới; phải chứa đủ mọi buổi của khóa. */
  orderedIds: z.array(z.uuid({ message: 'Mã buổi học không hợp lệ' })).min(1, 'Danh sách buổi học trống').max(200),
});

export type CourseListQuery = z.infer<typeof courseListQuerySchema>;
export type CreateCourseInput = z.infer<typeof createCourseSchema>;
export type UpdateCourseInput = z.infer<typeof updateCourseSchema>;
export type CreateLessonPlanInput = z.infer<typeof createLessonPlanSchema>;
export type UpdateLessonPlanInput = z.infer<typeof updateLessonPlanSchema>;
export type ReorderLessonPlansInput = z.infer<typeof reorderLessonPlansSchema>;
