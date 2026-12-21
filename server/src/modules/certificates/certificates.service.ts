import { createHash, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import QRCode from 'qrcode';
import { chromium, type Browser } from 'playwright';
import type { Request } from 'express';
import type { AuthContext } from '../../middlewares/auth';
import { prisma } from '../../config/prisma';
import { env } from '../../config/env';
import { AppError } from '../../utils/apiResponse';
import { metaFromRequest } from '../audit/audit.service';
import { auditInTx } from '../students/students.service';
import type { CertificateListQuery } from './certificates.schema';

let browserPromise: Promise<Browser> | null = null;
function chromiumExecutablePath(): string | undefined {
  if (process.env.PLAYWRIGHT_CHROMIUM_PATH) return process.env.PLAYWRIGHT_CHROMIUM_PATH;
  const bundled = chromium.executablePath();
  if (bundled && existsSync(bundled)) return bundled;
  if (process.platform === 'linux' && existsSync('/usr/bin/google-chrome')) return '/usr/bin/google-chrome';
  return undefined;
}
const browser = () => {
  if (!browserPromise) {
    const executablePath = chromiumExecutablePath();
    browserPromise = chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) }).catch((error) => {
      browserPromise = null;
      throw error;
    });
  }
  return browserPromise;
};
function isP2002(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
}

function canManageAll(ctx: AuthContext): boolean { return ctx.permissions.has('system.manage'); }
function canManageBranch(ctx: AuthContext, branchId: string): boolean {
  return canManageAll(ctx) || Boolean(ctx.branchId && ctx.branchId === branchId && (ctx.permissions.has('certificate.issue') || ctx.permissions.has('certificate.revoke')));
}
function dateVi(value: Date): string {
  return new Intl.DateTimeFormat('vi-VN', { dateStyle: 'long', timeZone: 'Asia/Ho_Chi_Minh' }).format(value);
}
function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char);
}

async function renderPdf(input: { name: string; studentCode: string; course: string; score: number; attendance: number; code: string; issuedAt: Date }): Promise<{ bytes: Buffer; hash: string }> {
  const verifyUrl = `${env.PUBLIC_APP_URL.replace(/\/$/, '')}/verify/${encodeURIComponent(input.code)}`;
  const qr = await QRCode.toDataURL(verifyUrl, { errorCorrectionLevel: 'M', margin: 1, width: 240, color: { dark: '#0F172A', light: '#FFFFFF' } });
  const fontDir = path.dirname(require.resolve('@fontsource/be-vietnam-pro/package.json'));
  const fontRegular = path.resolve(fontDir, 'files/be-vietnam-pro-vietnamese-400-normal.woff2');
  const fontSemibold = path.resolve(fontDir, 'files/be-vietnam-pro-vietnamese-600-normal.woff2');
  const html = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><style>
    @font-face{font-family:BeVietnam;src:url(${pathToFileURL(fontRegular).href}) format('woff2');font-weight:400}
    @font-face{font-family:BeVietnam;src:url(${pathToFileURL(fontSemibold).href}) format('woff2');font-weight:600}
    @page{size:A4 landscape;margin:0}*{box-sizing:border-box}body{margin:0;width:297mm;height:210mm;background:#fff;color:#0f172a;font-family:BeVietnam,Arial,sans-serif}.frame{margin:12mm;height:186mm;border:2px solid #1e3a8a;padding:12mm 17mm;position:relative;text-align:center}.inner{height:100%;border:1px solid #cbd5e1;padding:9mm 12mm}.label{color:#0f766e;letter-spacing:3px;font-size:11px;text-transform:uppercase}.brand{font-size:13px;font-weight:600;color:#1e3a8a}.title{font-size:35px;line-height:1.15;margin:7mm 0 2mm;color:#1e3a8a}.copy{font-size:14px;color:#475569;margin:3mm}.student{font-size:27px;font-weight:600;margin:5mm 0 3mm}.course{font-size:17px;font-weight:600;margin:2mm}.details{font-size:12px;color:#475569;margin-top:5mm}.footer{position:absolute;bottom:8mm;left:17mm;right:17mm;display:flex;justify-content:space-between;align-items:end;font-size:10px;color:#475569}.seal{width:27mm;height:27mm;object-fit:contain}.code{font-family:monospace;color:#1e3a8a}.number{font-variant-numeric:tabular-nums}</style></head><body><main class="frame"><div class="inner"><div class="brand">MERIDIAN ENGLISH · TRUNG TÂM ANH NGỮ ĐA CHI NHÁNH</div><div class="label">Chứng nhận hoàn thành khóa học</div><h1 class="title">CERTIFICATE OF COMPLETION</h1><p class="copy">Trân trọng xác nhận học viên</p><div class="student">${escapeHtml(input.name)}</div><p class="copy">Mã học viên <span class="code">${escapeHtml(input.studentCode)}</span> đã hoàn thành chương trình</p><div class="course">${escapeHtml(input.course)}</div><p class="details">Điểm tổng kết: <b class="number">${input.score.toFixed(2)}/10</b> &nbsp;·&nbsp; Chuyên cần: <b class="number">${input.attendance.toFixed(1)}%</b></p><p class="copy">Được cấp ngày ${dateVi(input.issuedAt)}</p><div class="footer"><div><div class="label">Mã xác thực</div><div class="code">${escapeHtml(input.code)}</div></div><img class="seal" src="${qr}" alt="Mã QR xác thực"/><div><div>Ban đào tạo</div><div style="margin-top:7mm;font-weight:600;color:#1e3a8a">Meridian English</div></div></div></div></main></body></html>`;
  const instance = await browser();
  const page = await instance.newPage({ viewport: { width: 1400, height: 990 }, deviceScaleFactor: 1 });
  try {
    await page.setContent(html, { waitUntil: 'networkidle' });
    await page.evaluate(async () => { await document.fonts.ready; });
    const bytes = await page.pdf({ format: 'A4', landscape: true, printBackground: true, preferCSSPageSize: true });
    return { bytes, hash: createHash('sha256').update(bytes).digest('hex') };
  } finally {
    await page.close();
  }
}

function certificateUrl(row: { verifyCode: string }): string { return `${env.PUBLIC_APP_URL.replace(/\/$/, '')}/verify/${encodeURIComponent(row.verifyCode)}`; }
function view(row: { id: string; verifyCode: string; finalScore: { toString(): string }; attendanceRate: { toString(): string }; status: string; issuedAt: Date; revokedAt: Date | null; revokeReason: string | null; pdfPath: string | null; enrollment: { student: { studentCode: string; user: { fullName: string } }; class: { id: string; code: string; name: string; branchId: string; branch: { name: string }; course: { name: string; minPassScore: { toString(): string }; minAttendance: { toString(): string } } } } }) {
  return { id: row.id, verifyCode: row.verifyCode, verifyUrl: certificateUrl(row), finalScore: row.finalScore.toString(), attendanceRate: row.attendanceRate.toString(), status: row.status, issuedAt: row.issuedAt.toISOString(), revokedAt: row.revokedAt?.toISOString() ?? null, revokeReason: row.revokeReason, pdfAvailable: Boolean(row.pdfPath), enrollment: { studentCode: row.enrollment.student.studentCode, studentName: row.enrollment.student.user.fullName, classId: row.enrollment.class.id, classCode: row.enrollment.class.code, className: row.enrollment.class.name, branchId: row.enrollment.class.branchId, branchName: row.enrollment.class.branch.name, courseName: row.enrollment.class.course.name, minPassScore: row.enrollment.class.course.minPassScore.toString(), minAttendance: row.enrollment.class.course.minAttendance.toString() } };
}

const certSelect = {
  id: true,
  verifyCode: true,
  finalScore: true,
  attendanceRate: true,
  status: true,
  issuedAt: true,
  revokedAt: true,
  revokeReason: true,
  pdfPath: true,
  enrollment: {
    select: {
      student: { select: { studentCode: true, user: { select: { fullName: true } } } },
      class: {
        select: {
          id: true, code: true, name: true, branchId: true,
          branch: { select: { name: true } },
          course: { select: { name: true, minPassScore: true, minAttendance: true } },
        },
      },
    },
  },
} as const;

async function certificateScopeWhere(ctx: AuthContext): Promise<{ enrollment?: Record<string, unknown> } | null> {
  if (canManageAll(ctx)) return {};
  const isBranchStaff = ctx.permissions.has('class.manage') || ctx.permissions.has('enrollment.approve') || ctx.permissions.has('certificate.issue') || ctx.permissions.has('certificate.revoke');
  if (isBranchStaff) return ctx.branchId ? { enrollment: { class: { branchId: ctx.branchId } } } : null;
  const profile = await prisma.studentProfile.findUnique({ where: { userId: ctx.id }, select: { id: true } });
  if (profile) return { enrollment: { studentId: profile.id } };
  if (ctx.permissions.has('lms.grade')) return { enrollment: { class: { OR: [{ mainTeacher: { userId: ctx.id } }, { assistantTeacher: { userId: ctx.id } }] } } };
  return null;
}

export async function listCertificates(ctx: AuthContext, query: CertificateListQuery) {
  if (!ctx.permissions.has('certificate.view')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem chứng chỉ');
  const scope = await certificateScopeWhere(ctx);
  if (!scope) return { rows: [], total: 0 };
  const where = {
    ...(query.status ? { status: query.status } : {}),
    ...scope,
    ...(query.q ? { OR: [
      { verifyCode: { contains: query.q, mode: 'insensitive' as const } },
      { enrollment: { student: { user: { fullName: { contains: query.q, mode: 'insensitive' as const } } } } },
      { enrollment: { student: { studentCode: { contains: query.q, mode: 'insensitive' as const } } } },
      { enrollment: { class: { code: { contains: query.q, mode: 'insensitive' as const } } } },
    ] } : {}),
  };
  const [rows, total] = await prisma.$transaction([
    prisma.certificate.findMany({ where, select: certSelect, orderBy: { issuedAt: 'desc' }, skip: (query.page - 1) * query.limit, take: query.limit }),
    prisma.certificate.count({ where }),
  ]);
  return { rows: rows.map(view), total };
}

export async function listEligibleEnrollments(ctx: AuthContext) {
  if (!ctx.permissions.has('certificate.issue') && !ctx.permissions.has('system.manage')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem danh sách xét chứng chỉ');
  const rows = await prisma.enrollment.findMany({
    where: { status: 'COMPLETED', class: { status: 'COMPLETED', ...(ctx.permissions.has('system.manage') ? {} : { branchId: ctx.branchId ?? '__none__' }) } },
    orderBy: { class: { endDate: 'desc' } }, take: 100,
    select: {
      id: true,
      student: { select: { studentCode: true, user: { select: { fullName: true } } } },
      class: {
        select: {
          id: true, code: true, name: true, branchId: true,
          branch: { select: { name: true } },
          course: { select: { name: true, minPassScore: true, minAttendance: true } },
          sessions: { where: { status: 'COMPLETED' }, select: { id: true, attendances: { select: { status: true } } } },
        },
      },
      grades: { select: { skill: true, score: true, weight: true, recordedAt: true } },
      certificate: { select: { id: true, verifyCode: true, status: true } },
    },
  });
  return rows.map((row) => {
    const sessions = row.class.sessions;
    const attended = sessions.filter((session) => session.attendances.some((a) => a.status === 'PRESENT' || a.status === 'LATE')).length;
    const attendanceRate = sessions.length ? Math.round(attended * 10000 / sessions.length) / 100 : 0;
    const skills = ['LISTENING', 'SPEAKING', 'READING', 'WRITING'].map((skill) => row.grades.filter((g) => g.skill === skill).sort((a, b) => b.recordedAt.getTime() - a.recordedAt.getTime())[0]);
    const complete = skills.every(Boolean) && Math.abs(skills.reduce((sum, g) => sum + (g ? Number(g.weight) : 0), 0) - 100) <= 0.01;
    const skillsScore = complete ? skills.reduce((sum, g) => sum + Number(g!.score) * Number(g!.weight) / 100, 0) : 0;
    const finalScore = Math.round(skillsScore * 100) / 100;
    const minPass = Number(row.class.course.minPassScore), minAtt = Number(row.class.course.minAttendance);
    const eligible = sessions.length > 0 && complete && attendanceRate >= minAtt && finalScore >= minPass;
    const currentCertificate = row.certificate?.status === 'VALID' ? { id: row.certificate.id, verifyCode: row.certificate.verifyCode, status: row.certificate.status } : null;
    return { enrollmentId: row.id, studentName: row.student.user.fullName, studentCode: row.student.studentCode, classId: row.class.id, classCode: row.class.code, className: row.class.name, branchId: row.class.branchId, branchName: row.class.branch.name, courseName: row.class.course.name, minPassScore: minPass, minAttendance: minAtt, attendanceRate, finalScore, complete, eligible, certificate: currentCertificate };
  });
}

export async function issueCertificate(ctx: AuthContext, enrollmentId: string, req: Request) {
  if (!ctx.permissions.has('certificate.issue')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền cấp chứng chỉ');
  const enrollment = await prisma.enrollment.findUnique({ where: { id: enrollmentId }, select: {
    id: true, status: true,
    student: { select: { studentCode: true, userId: true, user: { select: { fullName: true } } } },
    class: {
      select: {
        id: true, code: true, name: true, branchId: true, status: true, endDate: true,
        course: { select: { name: true, minPassScore: true, minAttendance: true } },
        sessions: { where: { status: 'COMPLETED' }, select: { id: true, attendances: { where: { enrollmentId }, select: { status: true } } } },
      },
    },
    grades: { select: { skill: true, score: true, weight: true, recordedAt: true } },
  } });
  if (!enrollment) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy ghi danh');
  if (!canManageBranch(ctx, enrollment.class.branchId)) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền cấp chứng chỉ ở chi nhánh này');
  if (enrollment.status !== 'COMPLETED' || enrollment.class.status !== 'COMPLETED' || enrollment.class.endDate.getTime() > Date.now()) throw new AppError(409, 'ENROLLMENT_NOT_COMPLETED', 'Chỉ ghi danh thuộc lớp đã hoàn thành mới được xét chứng chỉ');
  const sessions = enrollment.class.sessions;
  if (!sessions.length) throw new AppError(409, 'ATTENDANCE_DATA_MISSING', 'Chưa có buổi học hoàn thành để xét chuyên cần');
  const attended = sessions.filter((session) => session.attendances.some((attendance) => attendance.status === 'PRESENT' || attendance.status === 'LATE')).length;
  const attendanceRate = Math.round(attended * 10000 / sessions.length) / 100;
  const bySkill = new Map<string, { score: number; weight: number; recordedAt: Date }>();
  for (const grade of enrollment.grades) {
    if (grade.skill && ['LISTENING', 'SPEAKING', 'READING', 'WRITING'].includes(grade.skill)) {
      const old = bySkill.get(grade.skill);
      if (!old || grade.recordedAt > old.recordedAt) bySkill.set(grade.skill, { score: Number(grade.score), weight: Number(grade.weight), recordedAt: grade.recordedAt });
    }
  }
  const skillRows = ['LISTENING', 'SPEAKING', 'READING', 'WRITING'].map((skill) => bySkill.get(skill));
  if (skillRows.some((grade) => !grade)) throw new AppError(409, 'GRADES_INCOMPLETE', 'Cần đủ điểm Nghe, Nói, Đọc, Viết để xét chứng chỉ');
  const weightsTotal = skillRows.reduce((sum, grade) => sum + (grade?.weight ?? 0), 0);
  if (Math.abs(weightsTotal - 100) > 0.01) throw new AppError(409, 'GRADE_WEIGHTS_INVALID', 'Tổng trọng số điểm bốn kỹ năng phải bằng 100%');
  const skillsScore = skillRows.reduce((sum, grade) => sum + (grade?.score ?? 0) * (grade?.weight ?? 0) / 100, 0);
  const finalScore = Math.round(skillsScore * 100) / 100;
  const attendanceRequired = Number(enrollment.class.course.minAttendance);
  const scoreRequired = Number(enrollment.class.course.minPassScore);
  const eligible = attendanceRate >= attendanceRequired && finalScore >= scoreRequired;
  if (enrollment.student.userId === ctx.id) throw new AppError(403, 'FORBIDDEN', 'Không thể tự cấp chứng chỉ cho chính mình');
  if (!eligible) throw new AppError(409, 'GRADUATION_REQUIREMENTS_NOT_MET', 'Học viên chưa đạt yêu cầu tốt nghiệp', [
    { field: 'attendanceRate', message: `Chuyên cần ${attendanceRate}% / yêu cầu ${attendanceRequired}%` },
    { field: 'finalScore', message: `Điểm ${finalScore} / yêu cầu ${scoreRequired}` },
  ]);
  const prior = await prisma.certificate.findUnique({ where: { enrollmentId }, select: { status: true } });
  if (prior?.status === 'VALID') throw new AppError(409, 'CERTIFICATE_EXISTS', 'Ghi danh đã có chứng chỉ còn hiệu lực');
  const code = `MER-${new Date().getFullYear()}-${randomBytes(6).toString('hex').toUpperCase()}`;
  const issuedAt = new Date();
  const pdf = await renderPdf({ name: enrollment.student.user.fullName, studentCode: enrollment.student.studentCode, course: enrollment.class.course.name, score: finalScore, attendance: attendanceRate, code, issuedAt });
  const outputDir = path.resolve(env.uploadDir, 'certificates');
  await fs.mkdir(outputDir, { recursive: true, mode: 0o750 });
  const pdfPath = path.join(outputDir, `${code}.pdf`);
  await fs.writeFile(pdfPath, pdf.bytes, { mode: 0o640, flag: 'wx' });
  try {
    const relativePdfPath = path.relative(path.resolve(env.uploadDir), pdfPath).split(path.sep).join('/');
    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.certificate.findUnique({ where: { enrollmentId }, select: { id: true, status: true, verifyCode: true } });
      if (existing && existing.status === 'VALID') throw new AppError(409, 'CERTIFICATE_EXISTS', 'Ghi danh đã có chứng chỉ còn hiệu lực');
      if (existing?.status === 'REVOKED') {
        const certificate = await tx.certificate.update({
          where: { id: existing.id },
          data: { verifyCode: code, contentHash: pdf.hash, finalScore, attendanceRate, pdfPath: relativePdfPath, status: 'VALID', issuedAt, revokedAt: null, revokeReason: null, revokedById: null },
          select: certSelect,
        });
        await auditInTx(tx, ctx.id, 'CERTIFICATE_REISSUED', 'Certificate', certificate.id, { verifyCode: existing.verifyCode, status: existing.status }, { enrollmentId, verifyCode: code, contentHash: pdf.hash, finalScore, attendanceRate }, metaFromRequest(req));
        return certificate;
      }
      const certificate = await tx.certificate.create({ data: { enrollmentId, verifyCode: code, contentHash: pdf.hash, finalScore, attendanceRate, pdfPath: relativePdfPath }, select: certSelect });
      await auditInTx(tx, ctx.id, 'CERTIFICATE_ISSUED', 'Certificate', certificate.id, undefined, { enrollmentId, verifyCode: code, contentHash: pdf.hash, finalScore, attendanceRate }, metaFromRequest(req));
      return certificate;
    });
    return view(result);
  } catch (error) {
    await fs.unlink(pdfPath).catch(() => undefined);
    if (error instanceof AppError) throw error;
    if (isP2002(error)) throw new AppError(409, 'CERTIFICATE_EXISTS', 'Ghi danh đã có chứng chỉ; hãy tải lại danh sách trước khi cấp lại');
    throw error;
  }
}

export async function revokeCertificate(ctx: AuthContext, id: string, reason: string, req: Request) {
  if (!ctx.permissions.has('certificate.revoke')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền thu hồi chứng chỉ');
  return prisma.$transaction(async (tx) => {
    const before = await tx.certificate.findUnique({ where: { id }, select: { id: true, status: true, verifyCode: true, enrollment: { select: { class: { select: { branchId: true } } } } } });
    if (!before) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy chứng chỉ');
    if (!canManageBranch(ctx, before.enrollment.class.branchId)) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền thu hồi chứng chỉ ở chi nhánh này');
    if (before.status === 'REVOKED') throw new AppError(409, 'CERTIFICATE_ALREADY_REVOKED', 'Chứng chỉ đã được thu hồi');
    const now = new Date();
    const updated = await tx.certificate.update({ where: { id }, data: { status: 'REVOKED', revokedAt: now, revokeReason: reason, revokedById: ctx.id }, select: { id: true, verifyCode: true, status: true, revokedAt: true, revokeReason: true, revokedById: true } });
    await auditInTx(tx, ctx.id, 'CERTIFICATE_REVOKED', 'Certificate', id, { status: before.status }, { status: updated.status, verifyCode: updated.verifyCode, reason }, metaFromRequest(req));
    return { ...updated, revokedAt: updated.revokedAt?.toISOString() ?? null };
  });
}

export async function getPublicCertificate(verifyCode: string) {
  const row = await prisma.certificate.findUnique({ where: { verifyCode }, select: {
    id: true, verifyCode: true, contentHash: true, finalScore: true, attendanceRate: true, status: true, issuedAt: true, revokedAt: true, revokeReason: true,
    enrollment: {
      select: {
        student: { select: { studentCode: true, user: { select: { fullName: true } } } },
        class: { select: { name: true, course: { select: { name: true } }, branch: { select: { name: true } } } },
      },
    },
  } });
  if (!row) return null;
  return { verifyCode: row.verifyCode, status: row.status, studentName: row.enrollment.student.user.fullName, studentCode: row.enrollment.student.studentCode, className: row.enrollment.class.name, courseName: row.enrollment.class.course.name, branchName: row.enrollment.class.branch.name, finalScore: row.finalScore.toString(), attendanceRate: row.attendanceRate.toString(), issuedAt: row.issuedAt.toISOString(), revokedAt: row.revokedAt?.toISOString() ?? null, revokeReason: row.revokeReason };
}

export async function downloadCertificate(ctx: AuthContext, id: string) {
  if (!ctx.permissions.has('certificate.view')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền tải chứng chỉ');
  const row = await prisma.certificate.findUnique({ where: { id }, select: {
    id: true, status: true, pdfPath: true,
    enrollment: {
      select: {
        student: { select: { userId: true } },
        class: { select: { branchId: true, mainTeacher: { select: { userId: true } }, assistantTeacher: { select: { userId: true } } } },
      },
    },
  } });
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy chứng chỉ');
  const teacherOwnsClass = ctx.permissions.has('lms.grade') && (ctx.id === row.enrollment.class.mainTeacher.userId || ctx.id === row.enrollment.class.assistantTeacher?.userId);
  if (!canManageAll(ctx) && row.enrollment.student.userId !== ctx.id && !canManageBranch(ctx, row.enrollment.class.branchId) && !teacherOwnsClass) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền tải chứng chỉ này');
  if (row.status === 'REVOKED') throw new AppError(410, 'CERTIFICATE_REVOKED', 'Chứng chỉ đã bị thu hồi và không thể tải bản PDF có hiệu lực');
  if (!row.pdfPath) throw new AppError(404, 'PDF_NOT_AVAILABLE', 'Chưa có tệp PDF được lưu cho chứng chỉ này');
  const full = path.resolve(env.uploadDir, row.pdfPath);
  if (!full.startsWith(path.resolve(env.uploadDir, 'certificates') + path.sep)) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy tệp chứng chỉ');
  try { return { bytes: await fs.readFile(full), fileName: `chung-chi-${row.id}.pdf` }; } catch { throw new AppError(404, 'PDF_NOT_AVAILABLE', 'Tệp PDF chứng chỉ không tồn tại trên máy chủ'); }
}

export async function closeCertificateBrowser(): Promise<void> {
  if (browserPromise) { const instance = await browserPromise.catch(() => null); browserPromise = null; await instance?.close().catch(() => undefined); }
}
