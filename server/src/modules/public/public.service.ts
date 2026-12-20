import { CourseTrack, LeadSource, LeadStatus } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../utils/apiResponse';
import type { PublicLeadInput } from './public.schema';

export async function listPublicCourses() {
  return prisma.course.findMany({
    where: { isActive: true }, orderBy: [{ track: 'asc' }, { code: 'asc' }],
    select: { id: true, code: true, name: true, track: true, levelFrom: true, levelTo: true, totalSessions: true, durationMinutes: true, tuitionFee: true, description: true },
  }).then(rows => rows.map(row => ({ ...row, tuitionFee: row.tuitionFee.toString() })));
}

export async function listPublicBranches() {
  return prisma.branch.findMany({ where: { isActive: true }, orderBy: { code: 'asc' },
    select: { id: true, code: true, name: true, address: true, phone: true, email: true },
  });
}

export async function createPublicLead(input: PublicLeadInput) {
  const email = input.email?.trim() || undefined;
  const branchId = input.branchId;
  const testScheduledAt = input.testScheduledAt ? new Date(input.testScheduledAt) : undefined;
  if (testScheduledAt && testScheduledAt.getTime() <= Date.now()) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Thời gian đặt lịch phải ở tương lai', [{ field: 'testScheduledAt', message: 'Vui lòng chọn thời gian trong tương lai' }]);
  }
  if (branchId) {
    const branch = await prisma.branch.findFirst({ where: { id: branchId, isActive: true }, select: { id: true } });
    if (!branch) throw new AppError(400, 'VALIDATION_ERROR', 'Chi nhánh không tồn tại hoặc đã ngừng hoạt động', [{ field: 'branchId', message: 'Chọn một chi nhánh đang hoạt động' }]);
  }
  return prisma.$transaction(async tx => {
    const lead = await tx.lead.create({ data: {
      fullName: input.fullName.trim(), phone: input.phone.trim(), email, branchId,
      interestedTrack: input.interestedTrack as CourseTrack | undefined,
      source: LeadSource.WEBSITE, status: LeadStatus.NEW, testScheduledAt,
    }, select: { id: true } });
    await tx.leadActivity.create({ data: {
      leadId: lead.id, type: testScheduledAt ? 'TEST_BOOKED' : 'CONSULTATION_REQUESTED',
      content: testScheduledAt ? 'Khách đăng ký tư vấn và đặt lịch kiểm tra đầu vào qua trang công khai.' : 'Khách đăng ký tư vấn qua trang công khai.',
      nextStep: testScheduledAt,
    } });
    return { received: true };
  });
}
