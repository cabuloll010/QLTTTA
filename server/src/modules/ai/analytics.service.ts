import type { Request } from 'express';
import { prisma } from '../../config/prisma';
import { metaFromRequest } from '../audit/audit.service';
import { env } from '../../config/env';
import type { AuthContext } from '../../middlewares/auth';
import { AppError } from '../../utils/apiResponse';
import { requestAiJson } from '../../utils/aiClient';
import { isChainWide } from '../students/students.service';
import { dropoutExplanationSchema, forecastExplanationSchema, roadmapResponseSchema } from './ai.schema';

function assertPermission(ctx: AuthContext, permission: string) {
  if (!ctx.permissions.has(permission) && !ctx.permissions.has('system.manage')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền sử dụng tính năng AI này');
}
function assertBranch(ctx: AuthContext, branchId: string) {
  if (isChainWide(ctx)) return;
  if (!ctx.branchId || ctx.branchId !== branchId) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem dữ liệu ngoài chi nhánh');
}
function scorePct(value: unknown) { const n = Number(value); return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 0; }
function courseLevelScore(level: string, from: string, to: string) {
  const numeric = (v: string) => {
    const named = ({ PRE: 0, A1: 1, A2: 2, B1: 3, B2: 4, C1: 5, C2: 6 } as Record<string, number>)[v.toUpperCase()];
    return named ?? (Number.parseFloat(v) || 0);
  };
  const target = numeric(level);
  return target >= numeric(from) && target <= numeric(to) ? 0 : Math.min(Math.abs(target - numeric(from)), Math.abs(target - numeric(to)));
}

export async function listPlacementAttempts(ctx: AuthContext) {
  assertPermission(ctx, 'ai.forecast');
  const where = isChainWide(ctx) ? {} : { lead: { branchId: ctx.branchId ?? '__no_branch__' } };
  const rows = await prisma.placementAttempt.findMany({ where, orderBy: { submittedAt: 'desc' }, take: 100, select: { id: true, candidateName: true, candidatePhone: true, recommendedLevel: true, totalScore: true, submittedAt: true, lead: { select: { branchId: true } } } });
  return rows.map((row) => ({ ...row, totalScore: row.totalScore?.toString() ?? null, submittedAt: row.submittedAt?.toISOString() ?? null }));
}

export async function listDropoutCandidates(ctx: AuthContext) {
  assertPermission(ctx, 'ai.dropout_risk');
  const where = isChainWide(ctx) ? {} : { class: { branchId: ctx.branchId ?? '__no_branch__' } };
  const rows = await prisma.enrollment.findMany({ where: { ...where, status: 'ACTIVE' }, orderBy: { dropoutRiskScore: 'desc' }, take: 100, select: { id: true, dropoutRiskScore: true, student: { select: { studentCode: true, user: { select: { fullName: true } } } }, class: { select: { name: true, branchId: true } } } });
  return rows.map((row) => ({ id: row.id, studentName: row.student.user.fullName, studentCode: row.student.studentCode, className: row.class.name, branchId: row.class.branchId, riskScore: row.dropoutRiskScore }));
}

export async function makePlacementRoadmap(ctx: AuthContext, placementAttemptId: string, req: Request) {
  assertPermission(ctx, 'ai.forecast');
  const attempt = await prisma.placementAttempt.findUnique({ where: { id: placementAttemptId }, select: { id: true, candidateName: true, totalScore: true, recommendedLevel: true, skillScoresJson: true, lead: { select: { branchId: true } } } });
  if (!attempt) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy kết quả xếp lớp');
  if (attempt.lead?.branchId) assertBranch(ctx, attempt.lead.branchId);
  const level = attempt.recommendedLevel ?? 'A1';
  const courses = await prisma.course.findMany({ where: { isActive: true }, select: { id: true, code: true, name: true, track: true, levelFrom: true, levelTo: true, tuitionFee: true, totalSessions: true }, take: 200 });
  const ranked = courses.map((course) => ({ course, levelDistance: courseLevelScore(level, course.levelFrom, course.levelTo) })).sort((a, b) => a.levelDistance - b.levelDistance || a.course.id.localeCompare(b.course.id)).slice(0, 8);
  if (ranked.length === 0) throw new AppError(404, 'NO_COURSES', 'Chưa có khóa học hoạt động phù hợp với trình độ đầu vào');
  const recommendations = ranked.slice(0, 3).map(({ course }, index) => ({ courseId: course.id, reason: `Khóa ${course.name} (${course.levelFrom}–${course.levelTo}) phù hợp để bắt đầu từ trình độ ${level}.`, priority: index + 1 }));
  const fallback = { summary: `Kết quả xếp lớp của ${attempt.candidateName} là ${level}. Các khóa gợi ý được lấy từ danh mục khóa học đang hoạt động.`, recommendations, nextSteps: ['Tư vấn viên xác nhận mục tiêu học tập và thời gian phù hợp.', 'Kiểm tra lịch lớp đang mở trước khi ghi danh.'] };
  const result = await requestAiJson({ feature: 'ROADMAP', userId: ctx.id, timeoutMs: 20000, system: 'Chỉ giải thích lộ trình dựa trên dữ liệu khóa học được cung cấp. recommendations chỉ được tham chiếu chính xác courseId trong dữ liệu, không tự tạo ID. Không hứa lịch khai giảng hoặc học phí ngoài dữ liệu. Trả JSON theo schema.', prompt: JSON.stringify({ placement: { totalScore: attempt.totalScore?.toString() ?? null, recommendedLevel: level, skillScores: attempt.skillScoresJson }, realCourses: ranked.map(({ course }) => ({ id: course.id, name: course.name, track: course.track, from: course.levelFrom, to: course.levelTo, sessions: course.totalSessions })) }), fallback, schema: roadmapResponseSchema });
  const validIds = new Set(ranked.map(({ course }) => course.id));
  const safeRecommendations = result.data.recommendations.filter((item) => validIds.has(item.courseId));
  const safe = { status: 'DRAFT', modelGenerated: result.ok, level, summary: result.data.summary, recommendations: safeRecommendations.length ? safeRecommendations : recommendations, nextSteps: result.data.nextSteps, courses: ranked.map(({ course }) => ({ ...course, tuitionFee: course.tuitionFee.toString() })) };
  await prisma.placementAttempt.update({ where: { id: attempt.id }, data: { aiRoadmapJson: safe } });
  await prisma.aiQueryLog.create({ data: { userId: ctx.id, feature: 'ROADMAP', model: env.AI_MODEL_DEFAULT, promptSummary: `Roadmap ${attempt.id}`, status: result.ok ? 'SUCCESS' : 'ERROR', latencyMs: 0, errorMessage: result.ok ? null : 'Fallback lộ trình từ khóa học thật' } });
  await prisma.auditLog.create({ data: { actorId: ctx.id, action: 'AI_PLACEMENT_ROADMAP_CREATED', entity: 'PlacementAttempt', entityId: attempt.id, afterJson: { status: 'DRAFT', modelGenerated: result.ok, recommendationCount: safe.recommendations.length }, ...metaFromRequest(req) } });
  return safe;
}

export async function scoreDropoutRisk(ctx: AuthContext, enrollmentId: string, req: Request) {
  assertPermission(ctx, 'ai.dropout_risk');
  const enrollment = await prisma.enrollment.findUnique({ where: { id: enrollmentId }, select: { id: true, status: true, dropoutRiskScore: true, dropoutRiskNote: true, sessionsBought: true, sessionsUsed: true, student: { select: { user: { select: { fullName: true } } } }, class: { select: { branchId: true, name: true } }, attendances: { select: { status: true, checkedInAt: true }, orderBy: { checkedInAt: 'desc' }, take: 20 }, submissions: { select: { isLate: true, submittedAt: true, assignment: { select: { skill: true } } }, orderBy: { submittedAt: 'desc' }, take: 10 }, grades: { select: { score: true, recordedAt: true }, orderBy: { recordedAt: 'desc' }, take: 8 } } });
  if (!enrollment) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy ghi danh');
  assertBranch(ctx, enrollment.class.branchId);
  const attendanceCount = enrollment.attendances.length;
  const absent = enrollment.attendances.filter((row) => row.status === 'ABSENT').length;
  const late = enrollment.attendances.filter((row) => row.status === 'LATE').length;
  const attendancePct = attendanceCount ? ((attendanceCount - absent) / attendanceCount) * 100 : 100;
  const lateSubmissions = enrollment.submissions.filter((row) => row.isLate).length;
  const grades = enrollment.grades.map((row) => Number(row.score));
  const decline = grades.length >= 2 ? Math.max(0, grades[0] - grades[grades.length - 1]) : 0;
  const riskScore = Math.round(Math.min(100, Math.max(0, (100 - attendancePct) * 0.6 + Math.min(absent, 6) * 5 + Math.min(late, 4) * 3 + Math.min(lateSubmissions, 4) * 4 + Math.min(decline * 5, 20))));
  const fallback = { explanation: `Điểm rủi ro ${riskScore}/100 dựa trên chuyên cần ${Math.round(attendancePct)}%, ${absent} buổi vắng, ${late} buổi đi muộn và ${lateSubmissions} bài nộp trễ.`, actions: ['Giáo viên liên hệ học viên để tìm hiểu nguyên nhân.', 'Tư vấn viên đề xuất lịch học bù hoặc hỗ trợ phù hợp.'] };
  const result = await requestAiJson({ feature: 'DROPOUT', userId: ctx.id, timeoutMs: 15000, system: 'Giải thích nguy cơ bỏ học bằng tiếng Việt dựa đúng số liệu đã cho, không suy diễn thông tin cá nhân. Đưa ra hành động can thiệp thực tế, không phán xét. Trả JSON explanation và actions.', prompt: JSON.stringify({ student: enrollment.student.user.fullName, className: enrollment.class.name, riskScore, attendancePct: Math.round(attendancePct), absent, late, lateSubmissions, recentGrades: grades, remainingSessions: enrollment.sessionsBought - enrollment.sessionsUsed }), fallback, schema: dropoutExplanationSchema });
  const note = `${result.data.explanation} Hành động: ${result.data.actions.join(' ')}${result.ok ? '' : ' (giải thích theo công thức nền)'}`.slice(0, 2000);
  await prisma.enrollment.update({ where: { id: enrollment.id }, data: { dropoutRiskScore: riskScore, dropoutRiskNote: note } });
  await prisma.aiQueryLog.create({ data: { userId: ctx.id, feature: 'DROPOUT', model: env.AI_MODEL_DEFAULT, promptSummary: `Risk ${enrollment.id}: ${riskScore}`, status: result.ok ? 'SUCCESS' : 'ERROR', latencyMs: 0, errorMessage: result.ok ? null : 'Fallback công thức deterministic' } });
  await prisma.auditLog.create({ data: { actorId: ctx.id, action: 'AI_DROPOUT_RISK_SCORED', entity: 'Enrollment', entityId: enrollment.id, afterJson: { riskScore, attendancePct: Math.round(attendancePct), absent, late, lateSubmissions }, ...metaFromRequest(req) } });
  return { enrollmentId: enrollment.id, studentName: enrollment.student.user.fullName, className: enrollment.class.name, branchId: enrollment.class.branchId, riskScore, attendancePct: Math.round(attendancePct), absentCount: absent, lateCount: late, lateSubmissions, explanation: result.data.explanation, actions: result.data.actions };
}

function movingAverage(values: number[]) { if (values.length === 0) return 0; return values.reduce((sum, value) => sum + value, 0) / values.length; }
export async function forecastOperations(ctx: AuthContext, input: { branchId?: string; months: number }, req: Request) {
  assertPermission(ctx, 'ai.forecast');
  if (input.branchId) assertBranch(ctx, input.branchId);
  const branchFilter = input.branchId ? { branchId: input.branchId } : isChainWide(ctx) ? {} : { branchId: ctx.branchId ?? '__no_branch__' };
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1));
  const [payments, classes] = await Promise.all([
    prisma.payment.findMany({ where: { status: 'PAID', paidAt: { gte: start }, invoice: branchFilter }, select: { amount: true, paidAt: true, invoice: { select: { branchId: true } } } }),
    prisma.class.findMany({ where: { ...branchFilter, status: { in: ['PLANNED', 'OPEN', 'ONGOING'] } }, select: { id: true, name: true, maxStudents: true, _count: { select: { enrollments: { where: { status: 'ACTIVE' } } } } }, take: 500 }),
  ]);
  const monthKeys = Array.from({ length: 12 }, (_, index) => { const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11 + index, 1)); return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`; });
  const revenueMap = new Map(monthKeys.map((key) => [key, 0]));
  for (const payment of payments) { if (!payment.paidAt) continue; const key = `${payment.paidAt.getUTCFullYear()}-${String(payment.paidAt.getUTCMonth() + 1).padStart(2, '0')}`; revenueMap.set(key, (revenueMap.get(key) ?? 0) + Number(payment.amount)); }
  const series = monthKeys.map((month) => ({ month, revenue: Math.round(revenueMap.get(month) ?? 0) }));
  const history = series.slice(-Math.min(input.months, 12)).map((item) => item.revenue);
  const avg = movingAverage(history);
  const trend = history.length > 1 ? (history[history.length - 1] - history[0]) / Math.max(1, history.length - 1) : 0;
  const projectedRevenue = Math.max(0, Math.round(avg + trend));
  const fillRates = classes.map((row) => row.maxStudents ? row._count.enrollments / row.maxStudents * 100 : 0);
  const averageFillRate = fillRates.length ? fillRates.reduce((sum, rate) => sum + rate, 0) / fillRates.length : 0;
  const forecastBase = { projectedRevenue, averageFillRate: Math.round(averageFillRate), monthlyRevenue: series.slice(-input.months), classCount: classes.length, classesBelow50Pct: fillRates.filter((rate) => rate < 50).length };
  const fallback = { explanation: `Dự báo đường cơ sở ${projectedRevenue.toLocaleString('vi-VN')}₫ doanh thu tháng tới dựa trên trung bình và xu hướng ${history.length} tháng; lấp đầy lớp hiện tại trung bình ${Math.round(averageFillRate)}%.`, recommendations: ['Rà soát các lớp có tỷ lệ lấp đầy dưới 50% trước khi mở thêm lớp.', 'Đối chiếu dự báo với lịch tuyển sinh và mùa vụ thực tế.'] };
  const result = await requestAiJson({ feature: 'FORECAST', userId: ctx.id, timeoutMs: 15000, system: 'Giải thích dự báo thống kê bằng tiếng Việt, không thay đổi số dự báo đầu vào và không bịa số liệu. Đề xuất hành động thực tế về mở lớp và tuyển sinh. Trả JSON explanation và recommendations.', prompt: JSON.stringify(forecastBase), fallback, schema: forecastExplanationSchema });
  await prisma.aiQueryLog.create({ data: { userId: ctx.id, feature: 'FORECAST', model: env.AI_MODEL_DEFAULT, promptSummary: JSON.stringify({ months: input.months, branchId: input.branchId ?? null }), status: result.ok ? 'SUCCESS' : 'ERROR', latencyMs: 0, errorMessage: result.ok ? null : 'Fallback forecast baseline thống kê' } });
  await prisma.auditLog.create({ data: { actorId: ctx.id, action: 'AI_FORECAST_CREATED', entity: 'Forecast', entityId: input.branchId ?? null, afterJson: { ...forecastBase, branchId: input.branchId ?? null }, ...metaFromRequest(req) } });
  return { ...forecastBase, explanation: result.data.explanation, recommendations: result.data.recommendations };
}
