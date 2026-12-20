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
