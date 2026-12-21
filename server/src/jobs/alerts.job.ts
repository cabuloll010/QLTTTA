import { prisma } from '../config/prisma';
import { emitToUser } from '../config/socket';
import { sendMail } from '../utils/mailer';
import { logger } from '../config/logger';

export interface AlertSweepResult {
  runAt: string;
  counts: { expiringEnrollments: number; lowAttendance: number; overdueTuition: number; underfilledClasses: number; dueAssets: number };
  createdNotifications: number;
}
function dayStart(date: Date): Date { return new Date(`${new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(date)}T00:00:00+07:00`); }
async function alreadyNotifiedToday(userId: string, type: string, title: string, since: Date): Promise<boolean> {
  const row = await prisma.notification.findFirst({ where: { userId, type, title, createdAt: { gte: since } }, select: { id: true } });
  return Boolean(row);
}
async function createOnce(userId: string, input: { type: string; title: string; body: string; linkUrl?: string }, since: Date): Promise<boolean> {
  if (await alreadyNotifiedToday(userId, input.type, input.title, since)) return false;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, fullName: true, status: true } });
  const sentEmail = user?.status === 'ACTIVE' ? await sendMail({ to: user.email, subject: `[Meridian English] ${input.title}`, text: `Xin chào ${user.fullName},\n${input.body}` }) : false;
  const row = await prisma.notification.create({ data: { userId, type: input.type, title: input.title, body: input.body, channel: sentEmail ? 'BOTH' : 'IN_APP', sentEmail, linkUrl: input.linkUrl ?? null }, select: { id: true, userId: true, type: true, title: true, body: true, channel: true, linkUrl: true, isRead: true, sentEmail: true, createdAt: true } });
  emitToUser(userId, 'notification:new', { ...row, createdAt: row.createdAt.toISOString() });
  return true;
}
async function branchManagerIds(branchId: string): Promise<string[]> {
  const rows = await prisma.user.findMany({ where: { status: 'ACTIVE', branchId, userRoles: { some: { role: { rolePermissions: { some: { permission: { code: 'enrollment.approve' } } } } } } }, select: { id: true }, take: 20 });
  return rows.map((row) => row.id);
}

/** Quét đa điều kiện cảnh báo nghiệp vụ; chạy lặp an toàn nhờ chống trùng theo ngày/người/loại. */
export async function runAlertSweep(now = new Date()): Promise<AlertSweepResult> {
  const since = dayStart(now);
  const in30 = new Date(now.getTime() + 30 * 86400000);
  const in7 = new Date(now.getTime() + 7 * 86400000);
  const counts = { expiringEnrollments: 0, lowAttendance: 0, overdueTuition: 0, underfilledClasses: 0, dueAssets: 0 };
  let createdNotifications = 0;

  const expiring = await prisma.enrollment.findMany({
    where: { status: 'ACTIVE', OR: [{ sessionsBought: { lte: 4 } }, { class: { endDate: { lte: in30 } } }] },
    take: 100,
    select: { id: true, sessionsBought: true, sessionsUsed: true, student: { select: { userId: true, user: { select: { fullName: true } } } }, class: { select: { id: true, code: true, endDate: true, branchId: true } } },
  });
  for (const item of expiring) {
    counts.expiringEnrollments += 1;
    const remaining = Math.max(0, item.sessionsBought - item.sessionsUsed);
    if (await createOnce(item.student.userId, { type: 'ALERT_EXPIRING_COURSE', title: `Sắp hoàn thành khóa ${item.class.code}`, body: `Bạn còn ${remaining} buổi học của lớp ${item.class.code}. Liên hệ tư vấn viên để được tư vấn lộ trình tái đăng ký.`, linkUrl: '/portal/lms' }, since)) createdNotifications += 1;
    for (const managerId of await branchManagerIds(item.class.branchId)) {
      if (await createOnce(managerId, { type: 'ALERT_EXPIRING_ENROLLMENT', title: `Học viên sắp hết buổi: ${item.student.user.fullName}`, body: `Lớp ${item.class.code} sắp kết thúc hoặc học viên còn ${remaining} buổi. Cần chăm sóc tái đăng ký.`, linkUrl: '/erp/retention' }, since)) createdNotifications += 1;
    }
  }

  const attendanceGroups = await prisma.attendance.groupBy({ by: ['enrollmentId'], where: { status: 'ABSENT' }, _count: { _all: true }, having: { enrollmentId: { _count: { gte: 1 } } }, orderBy: { enrollmentId: 'asc' }, take: 300 });
  for (const group of attendanceGroups) {
    const enrollment = await prisma.enrollment.findUnique({ where: { id: group.enrollmentId }, select: { status: true, student: { select: { userId: true } }, class: { select: { id: true, code: true } }, _count: { select: { attendances: true } } } });
    if (!enrollment || enrollment.status !== 'ACTIVE' || enrollment._count.attendances === 0) continue;
    const absentCount = group._count._all;
    const rate = absentCount / enrollment._count.attendances;
    if (rate < 0.2) continue;
    counts.lowAttendance += 1;
    if (await createOnce(enrollment.student.userId, { type: 'ALERT_LOW_ATTENDANCE', title: `Chuyên cần lớp ${enrollment.class.code} cần chú ý`, body: `Bạn đã vắng ${absentCount}/${enrollment._count.attendances} buổi (${Math.round(rate * 100)}%). Vui lòng liên hệ giáo vụ để học bù.`, linkUrl: '/portal/attendance' }, since)) createdNotifications += 1;
  }

  const overdue = await prisma.invoice.findMany({ where: { status: { in: ['UNPAID', 'PARTIAL', 'OVERDUE'] }, dueDate: { lte: in7 } }, take: 150, select: { id: true, invoiceNumber: true, branchId: true, totalAmount: true, paidAmount: true, dueDate: true, enrollment: { select: { student: { select: { userId: true } } } } } });
  for (const invoice of overdue) {
    counts.overdueTuition += 1;
    const outstanding = invoice.totalAmount.minus(invoice.paidAmount);
    if (outstanding.lte(0)) continue;
    if (await createOnce(invoice.enrollment.student.userId, { type: 'ALERT_TUITION_DUE', title: `Nhắc thanh toán hóa đơn ${invoice.invoiceNumber}`, body: `Hóa đơn ${invoice.invoiceNumber} còn ${outstanding.toFixed(0)}₫, hạn ${invoice.dueDate.toISOString().slice(0, 10)}. Vui lòng thanh toán VietQR trong mục Học phí.`, linkUrl: '/finance' }, since)) createdNotifications += 1;
    for (const managerId of await branchManagerIds(invoice.branchId)) {
      if (await createOnce(managerId, { type: 'ALERT_TUITION_OVERDUE', title: `Công nợ sắp/quá hạn: ${invoice.invoiceNumber}`, body: `Hóa đơn ${invoice.invoiceNumber} còn ${outstanding.toFixed(0)}₫, đến hạn ${invoice.dueDate.toISOString().slice(0, 10)}.`, linkUrl: '/finance' }, since)) createdNotifications += 1;
    }
  }

  const classes = await prisma.class.findMany({ where: { status: { in: ['OPEN', 'PLANNED'] }, startDate: { lte: in7 } }, take: 60, select: { id: true, code: true, branchId: true, minStudents: true, startDate: true, _count: { select: { enrollments: { where: { status: { in: ['ACTIVE', 'RESERVED'] } } } } } } });
  for (const cls of classes) {
    if (cls._count.enrollments >= cls.minStudents) continue;
    counts.underfilledClasses += 1;
    for (const managerId of await branchManagerIds(cls.branchId)) {
      if (await createOnce(managerId, { type: 'ALERT_UNDERFILLED_CLASS', title: `Lớp ${cls.code} thiếu sĩ số`, body: `Lớp ${cls.code} mới có ${cls._count.enrollments}/${cls.minStudents} học viên tối thiểu, khai giảng ${cls.startDate.toISOString().slice(0, 10)}.`, linkUrl: '/erp/timetable' }, since)) createdNotifications += 1;
    }
  }

  const assets = await prisma.asset.findMany({ where: { status: { notIn: ['RETIRED', 'BROKEN'] }, nextMaintainAt: { lte: in7 } }, take: 100, select: { id: true, code: true, name: true, nextMaintainAt: true, room: { select: { branchId: true } } } });
  for (const asset of assets) {
    if (!asset.nextMaintainAt) continue;
    counts.dueAssets += 1;
    for (const managerId of await branchManagerIds(asset.room.branchId)) {
      if (await createOnce(managerId, { type: 'ALERT_ASSET_MAINTENANCE', title: `Thiết bị ${asset.code} đến hạn bảo trì`, body: `${asset.name} cần bảo trì trước ${asset.nextMaintainAt.toISOString().slice(0, 10)}.`, linkUrl: '/erp/assets' }, since)) createdNotifications += 1;
    }
  }

  logger.info('Đã chạy cảnh báo tự động', { counts, createdNotifications });
  return { runAt: now.toISOString(), counts, createdNotifications };
}

let timer: ReturnType<typeof setInterval> | null = null;
export function startAlertJob(intervalMs = 10 * 60 * 1000): void {
  if (timer) return;
  timer = setInterval(() => { void runAlertSweep().catch((error: unknown) => logger.warn('Cảnh báo tự động lỗi', { reason: error instanceof Error ? error.message : String(error) })); }, intervalMs);
  timer.unref?.();
}
export function stopAlertJob(): void { if (timer) { clearInterval(timer); timer = null; } }
