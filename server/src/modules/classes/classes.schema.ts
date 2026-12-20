import { z } from 'zod';

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Giờ phải theo định dạng HH:mm');
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày phải theo định dạng YYYY-MM-DD');

const slotSchema = z
  .object({
    roomId: z.uuid({ message: 'Phòng học không hợp lệ' }),
    teacherId: z.uuid({ message: 'Giảng viên không hợp lệ' }),
    dayOfWeek: z.number().int().min(1, 'Thứ phải từ 1 (Thứ 2) đến 7 (Chủ nhật)').max(7),
    startTime: hhmm,
    endTime: hhmm,
  })
  .refine((v) => v.startTime < v.endTime, { message: 'Giờ kết thúc phải sau giờ bắt đầu' });

export const createClassSchema = z
  .object({
    code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{2,30}$/, 'Mã lớp chỉ gồm chữ không dấu, số và dấu gạch ngang'),
    name: z.string().trim().min(2, 'Tên lớp quá ngắn').max(120, 'Tên lớp quá dài'),
    branchId: z.uuid({ message: 'Chi nhánh không hợp lệ' }),
    courseId: z.uuid({ message: 'Khóa học không hợp lệ' }),
    mainTeacherId: z.uuid({ message: 'Giảng viên chính không hợp lệ' }),
    assistantTeacherId: z.uuid({ message: 'Trợ giảng không hợp lệ' }).nullable().optional(),
    maxStudents: z.number().int().min(1, 'Sĩ số tối đa tối thiểu 1').max(200),
    minStudents: z.number().int().min(1).max(200),
    startDate: ymd,
    status: z.enum(['PLANNED', 'OPEN']).default('OPEN'),
    /** Lịch tuần: mỗi thứ tối đa một khung giờ. Phòng và giảng viên lấy từ từng khung. */
    schedules: z.array(slotSchema).min(1, 'Cần ít nhất một khung lịch học').max(7),
  })
  .refine((v) => new Set(v.schedules.map((s) => s.dayOfWeek)).size === v.schedules.length, {
    message: 'Mỗi thứ chỉ được khai báo một khung giờ',
    path: ['schedules'],
  });

export const timetableQuerySchema = z
  .object({
    from: ymd,
    to: ymd,
    branchId: z.uuid().optional(),
  })
  .refine((v) => v.from <= v.to, { message: 'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc' });

export type CreateClassInput = z.infer<typeof createClassSchema>;
export type TimetableQuery = z.infer<typeof timetableQuerySchema>;
