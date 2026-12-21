import { z } from 'zod';

const vietnamesePhone = z.string().trim().regex(/^(?:0[0-9]{9}|\+84[0-9]{9})$/, 'Số điện thoại Việt Nam không hợp lệ');
const uuid = z.string().uuid('Mã chi nhánh không hợp lệ');

export const publicLeadSchema = z.object({
  fullName: z.string().trim().min(2, 'Vui lòng nhập họ tên').max(120),
  phone: vietnamesePhone,
  email: z.string().trim().email('Email không hợp lệ').max(254).optional().or(z.literal('')),
  branchId: uuid.optional(),
  interestedTrack: z.enum(['COMMUNICATION', 'TOEIC', 'IELTS', 'KIDS', 'BUSINESS']).optional(),
  testScheduledAt: z.string().datetime({ offset: true }).optional(),
}).strict();
export type PublicLeadInput = z.infer<typeof publicLeadSchema>;

export const placementSubmitSchema = z.object({
  examId: z.uuid('Mã bài kiểm tra không hợp lệ'),
  candidateName: z.string().trim().min(2, 'Vui lòng nhập họ tên').max(120, 'Họ tên quá dài'),
  candidatePhone: vietnamesePhone,
  candidateEmail: z.string().trim().email('Email không hợp lệ').max(254).optional().or(z.literal('')),
  answers: z.array(
    z.object({
      questionId: z.uuid('Mã câu hỏi không hợp lệ'),
      answer: z.string().trim().min(1, 'Đáp án không được để trống').max(500, 'Đáp án quá dài'),
    }).strict(),
  ).max(200, 'Số câu trả lời vượt quá giới hạn'),
}).strict();
export type PlacementSubmitInput = z.infer<typeof placementSubmitSchema>;
