import type { Prisma, SkillType } from '@prisma/client';
import type { Request } from 'express';
import { randomUUID } from 'node:crypto';
import { prisma } from '../../config/prisma';
import { AppError } from '../../utils/apiResponse';
import type { AuthContext } from '../../middlewares/auth';
import {
  persistUpload,
  removeStoredFile,
  type VerifiedUpload,
} from '../../middlewares/upload';
import { auditInTx } from '../students/students.service';
import { metaFromRequest } from '../audit/audit.service';
import type {
  CreateAssignmentInput,
  CreateMaterialInput,
  GradeSubmissionInput,
  SubmitAssignmentInput,
  UpdateAssignmentInput,
} from './lms.schema';

const materialSelect = {
  id: true,
  sessionId: true,
  title: true,
  fileName: true,
  mimeType: true,
  sizeBytes: true,
  uploadedById: true,
  createdAt: true,
  session: {
    select: {
      id: true,
      sessionNumber: true,
      sessionDate: true,
      class: {
        select: {
          id: true,
          code: true,
          name: true,
          branchId: true,
          mainTeacher: { select: { userId: true } },
          assistantTeacher: { select: { userId: true } },
        },
      },
    },
  },
} satisfies Prisma.MaterialSelect;

type MaterialRow = Prisma.MaterialGetPayload<{ select: typeof materialSelect }>;

function hasClassManagementScope(ctx: AuthContext, branchId: string): boolean {
  return Boolean(
    ctx.branchId &&
    ctx.branchId === branchId &&
    (ctx.permissions.has('class.manage') || ctx.permissions.has('branch.manage')),
  );
}

function assertStaffClass(
  ctx: AuthContext,
  row: { branchId: string; mainTeacherUserId: string; assistantTeacherUserId: string | null },
) {
  if (ctx.permissions.has('system.manage')) return;
  const teacherCanManage =
    ctx.permissions.has('lms.manage_material') &&
    (ctx.id === row.mainTeacherUserId || ctx.id === row.assistantTeacherUserId);
  const branchCanManage = ctx.permissions.has('lms.manage_material') && hasClassManagementScope(ctx, row.branchId);
  if (!teacherCanManage && !branchCanManage) {
    throw new AppError(403, 'FORBIDDEN', 'Chỉ giảng viên phụ trách hoặc quản lý đúng chi nhánh mới thao tác được lớp này');
  }
}

function assertStaffGrade(
  ctx: AuthContext,
  row: { branchId: string; mainTeacherUserId: string; assistantTeacherUserId: string | null },
) {
  if (ctx.permissions.has('system.manage')) return;
  const teacherCanGrade =
    ctx.permissions.has('lms.grade') &&
    (ctx.id === row.mainTeacherUserId || ctx.id === row.assistantTeacherUserId);
  const branchCanGrade =
    ctx.permissions.has('lms.grade') &&
    hasClassManagementScope(ctx, row.branchId);
  if (!teacherCanGrade && !branchCanGrade) {
    throw new AppError(403, 'FORBIDDEN', 'Chỉ giảng viên phụ trách hoặc quản lý đúng chi nhánh mới thao tác được lớp này');
  }
}

function roundScore(score: number): number {
  return Math.round((score + Number.EPSILON) * 100) / 100;
}

function classStaffScope() {
  return {
    branchId: true,
    mainTeacher: { select: { userId: true } },
    assistantTeacher: { select: { userId: true } },
  } satisfies Prisma.ClassSelect;
}

function assertStudentPermission(ctx: AuthContext) {
  if (!ctx.permissions.has('lms.submit')) {
    throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền nộp bài');
  }
}

/**
 * Trạng thái ghi danh được phép XEM học liệu/bài tập/điểm (kể cả lớp đã hoàn thành).
 * Nộp bài mới vẫn chỉ cho ACTIVE — xem activeEnrollmentForClass.
 */
const VIEWABLE_ENROLLMENT_STATUSES: Array<'ACTIVE' | 'COMPLETED'> = ['ACTIVE', 'COMPLETED'];

async function findActiveEnrollment(userId: string, classId: string, statuses: Array<'ACTIVE' | 'COMPLETED'> = ['ACTIVE']) {
  const student = await prisma.studentProfile.findUnique({ where: { userId }, select: { id: true } });
  if (!student) return null;
  return prisma.enrollment.findFirst({
    where: { studentId: student.id, classId, status: { in: statuses } },
    select: { id: true },
  });
}

async function activeEnrollmentForClass(userId: string, classId: string) {
  const student = await prisma.studentProfile.findUnique({ where: { userId }, select: { id: true } });
  if (!student) throw new AppError(403, 'FORBIDDEN', 'Tài khoản hiện tại không phải tài khoản học viên');
  const enrollment = await findActiveEnrollment(userId, classId);
  if (!enrollment) throw new AppError(403, 'FORBIDDEN', 'Bạn không có ghi danh đang hoạt động trong lớp này');
  return enrollment;
}

async function assertMaterialViewer(ctx: AuthContext, material: MaterialRow) {
  const scope = {
    branchId: material.session.class.branchId,
    mainTeacherUserId: material.session.class.mainTeacher.userId,
    assistantTeacherUserId: material.session.class.assistantTeacher?.userId ?? null,
  };
  if (ctx.permissions.has('system.manage')) return;
  if (
    ctx.permissions.has('lms.manage_material') &&
    (ctx.id === scope.mainTeacherUserId || ctx.id === scope.assistantTeacherUserId)
  ) return;
  if (ctx.permissions.has('lms.manage_material') && hasClassManagementScope(ctx, scope.branchId)) return;
  if ((await findActiveEnrollment(ctx.id, material.session.class.id, VIEWABLE_ENROLLMENT_STATUSES)) === null) {
    throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền truy cập học liệu này');
  }
}

async function assertAssignmentViewer(ctx: AuthContext, classId: string) {
  if (ctx.permissions.has('system.manage')) return;
  const cls = await prisma.class.findUnique({ where: { id: classId }, select: classStaffScope() });
  if (!cls) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy lớp học');
  if (ctx.permissions.has('lms.manage_material') &&
      (ctx.id === cls.mainTeacher.userId || ctx.id === cls.assistantTeacher?.userId)) return;
  if (ctx.permissions.has('lms.manage_material') && hasClassManagementScope(ctx, cls.branchId)) return;
  if ((await findActiveEnrollment(ctx.id, classId)) === null) {
    throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền truy cập tệp đề bài này');
  }
}

async function assignmentForStaff(ctx: AuthContext, assignmentId: string) {
  const assignment = await prisma.assignment.findUnique({
    where: { id: assignmentId },
    select: {
      id: true,
      classId: true,
      title: true,
      skill: true,
      description: true,
      attachment: true,
      dueAt: true,
      maxScore: true,
      class: { select: classStaffScope() },
      submissions: { select: { id: true, score: true, teacherFeedback: true, gradedById: true, gradedAt: true } },
    },
  });
  if (!assignment) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy bài tập');
  if (!ctx.permissions.has('lms.manage_material')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền thao tác với bài tập này');
  assertStaffClass(ctx, {
    branchId: assignment.class.branchId,
    mainTeacherUserId: assignment.class.mainTeacher.userId,
    assistantTeacherUserId: assignment.class.assistantTeacher?.userId ?? null,
  });
  return assignment;
}

function classScopeForViewer(ctx: AuthContext, branchWide = false): Prisma.ClassWhereInput | null {
  if (ctx.permissions.has('system.manage')) return {};
  const or: Prisma.ClassWhereInput[] = [
    { mainTeacher: { userId: ctx.id } },
    { assistantTeacher: { userId: ctx.id } },
  ];
  if (branchWide && ctx.branchId && (ctx.permissions.has('class.manage') || ctx.permissions.has('branch.manage'))) {
    or.push({ branchId: ctx.branchId });
  }
  return ctx.permissions.has('system.manage')
    ? {}
    : branchWide && hasClassManagementScope(ctx, ctx.branchId ?? '')
      ? { OR: [...or, { branchId: ctx.branchId! }] }
      : { OR: or };
}

export async function listSessions(ctx: AuthContext, search?: string) {
  if (!ctx.permissions.has('lms.view')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem học liệu');
  const isStaff = ctx.permissions.has('lms.manage_material') || ctx.permissions.has('system.manage');
  let classFilter: Prisma.ClassSessionWhereInput;
  if (isStaff) {
    const classWhere = classScopeForViewer(ctx, true) ?? {};
    classFilter = { class: classWhere };
  } else {
    const student = await prisma.studentProfile.findUnique({ where: { userId: ctx.id }, select: { id: true } });
    const studentEnrollment = student ? await prisma.enrollment.findMany({
      where: { studentId: student.id, status: { in: VIEWABLE_ENROLLMENT_STATUSES } },
      select: { classId: true },
    }) : [];
    const classIds = [...new Set(studentEnrollment.map((row) => row.classId))];
    classFilter = { classId: { in: classIds } };
  }
  const rows = await prisma.classSession.findMany({
    where: {
      ...classFilter,
      ...(search ? { OR: [{ topic: { contains: search, mode: 'insensitive' } }, { class: { name: { contains: search, mode: 'insensitive' } } }, { class: { code: { contains: search, mode: 'insensitive' } } }] } : {}),
    },
    orderBy: [{ sessionDate: 'desc' }, { sessionNumber: 'desc' }],
    take: 100,
    select: {
      id: true,
      sessionNumber: true,
      sessionDate: true,
      topic: true,
      class: { select: { id: true, code: true, name: true } },
      _count: { select: { materials: true } },
    },
  });
  return rows;
}

export async function listMaterials(ctx: AuthContext, sessionId?: string) {
  if (!ctx.permissions.has('lms.view')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem học liệu');
  const isStaff = ctx.permissions.has('lms.manage_material') || ctx.permissions.has('system.manage');
  let classWhere: Prisma.ClassWhereInput;
  if (isStaff) {
    classWhere = classScopeForViewer(ctx, true) ?? {};
  } else {
    const student = await prisma.studentProfile.findUnique({ where: { userId: ctx.id }, select: { id: true } });
    const studentClassIds = student ? (await prisma.enrollment.findMany({
      where: { studentId: student.id, status: { in: VIEWABLE_ENROLLMENT_STATUSES } },
      select: { classId: true },
    })).map((row) => row.classId) : [];
    classWhere = { id: { in: studentClassIds } };
  }
  const materials = await prisma.material.findMany({
    where: {
      ...(sessionId ? { sessionId } : {}),
      session: { class: classWhere },
    },
    orderBy: { createdAt: 'desc' },
    take: 200,
    select: materialSelect,
  });
  return materials;
}

export async function createMaterial(ctx: AuthContext, input: CreateMaterialInput, file: VerifiedUpload, req: Request) {
  if (!ctx.permissions.has('lms.manage_material')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền quản lý học liệu');
  const session = await prisma.classSession.findUnique({
    where: { id: input.sessionId },
    select: { id: true, class: { select: classStaffScope() } },
  });
  if (!session) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy buổi học');
  assertStaffClass(ctx, {
    branchId: session.class.branchId,
    mainTeacherUserId: session.class.mainTeacher.userId,
    assistantTeacherUserId: session.class.assistantTeacher?.userId ?? null,
  });

  const id = randomUUID();
  const storagePath = await persistUpload('materials', file, id);
  try {
    return await prisma.$transaction(async (tx) => {
      const row = await tx.material.create({
        data: {
          id,
          sessionId: session.id,
          title: input.title,
          fileName: file.fileName,
          storagePath,
          mimeType: file.mimeType,
          sizeBytes: file.size,
          uploadedById: ctx.id,
        },
        select: { id: true, sessionId: true, title: true, fileName: true, mimeType: true, sizeBytes: true, createdAt: true },
      });
      await auditInTx(tx, ctx.id, 'LMS_MATERIAL_UPLOADED', 'Material', id, undefined, {
        sessionId: row.sessionId,
        title: row.title,
        fileName: row.fileName,
        mimeType: row.mimeType,
        sizeBytes: row.sizeBytes,
      }, metaFromRequest(req));
      return row;
    });
  } catch (error) {
    await removeStoredFile(storagePath);
    throw error;
  }
}

export async function deleteMaterial(ctx: AuthContext, materialId: string, req: Request) {
  const material = await prisma.material.findUnique({ where: { id: materialId }, select: { ...materialSelect, storagePath: true } });
  if (!material) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy học liệu');
  if (!ctx.permissions.has('lms.manage_material')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền quản lý học liệu');
  assertStaffClass(ctx, {
    branchId: material.session.class.branchId,
    mainTeacherUserId: material.session.class.mainTeacher.userId,
    assistantTeacherUserId: material.session.class.assistantTeacher?.userId ?? null,
  });
  await prisma.$transaction(async (tx) => {
    await tx.material.delete({ where: { id: materialId } });
    await auditInTx(tx, ctx.id, 'LMS_MATERIAL_DELETED', 'Material', materialId, {
      sessionId: material.sessionId,
      title: material.title,
      fileName: material.fileName,
      mimeType: material.mimeType,
    }, undefined, metaFromRequest(req));
  });
  await removeStoredFile(material.storagePath);
  return { id: materialId };
}

export async function getMaterialForDownload(ctx: AuthContext, materialId: string) {
  const material = await prisma.material.findUnique({
    where: { id: materialId },
    select: { ...materialSelect, storagePath: true },
  });
  if (!material) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy học liệu');
  await assertMaterialViewer(ctx, material);
  return material;
}

export async function createAssignment(ctx: AuthContext, input: CreateAssignmentInput, attachment: VerifiedUpload | undefined, req: Request) {
  if (!ctx.permissions.has('lms.manage_material')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền giao bài tập');
  const cls = await prisma.class.findUnique({ where: { id: input.classId }, select: classStaffScope() });
  if (!cls) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy lớp học');
  assertStaffClass(ctx, {
    branchId: cls.branchId,
    mainTeacherUserId: cls.mainTeacher.userId,
    assistantTeacherUserId: cls.assistantTeacher?.userId ?? null,
  });
  const id = randomUUID();
  const attachmentPath = attachment ? await persistUpload('materials', attachment, id) : null;
  try {
    return await prisma.$transaction(async (tx) => {
      const row = await tx.assignment.create({
        data: {
          id,
          classId: input.classId,
          title: input.title,
          skill: input.skill as SkillType,
          description: input.description,
          attachment: attachmentPath,
          dueAt: new Date(input.dueAt),
          maxScore: input.maxScore,
        },
        select: {
          id: true,
          classId: true,
          title: true,
          skill: true,
          description: true,
          attachment: true,
          dueAt: true,
          maxScore: true,
          createdAt: true,
        },
      });
      await auditInTx(tx, ctx.id, 'LMS_ASSIGNMENT_CREATED', 'Assignment', id, undefined, {
        classId: row.classId,
        title: row.title,
        skill: row.skill,
        dueAt: row.dueAt.toISOString(),
        maxScore: Number(row.maxScore),
      }, metaFromRequest(req));
      return row;
    });
  } catch (error) {
    await removeStoredFile(attachmentPath);
    throw error;
  }
}

export async function listAssignments(ctx: AuthContext, search?: string) {
  if (!ctx.permissions.has('lms.view')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem bài tập');
  const student = await prisma.studentProfile.findUnique({ where: { userId: ctx.id }, select: { id: true } });
  const studentClassIds = student ? (await prisma.enrollment.findMany({
    where: { studentId: student.id, status: { in: VIEWABLE_ENROLLMENT_STATUSES } },
    select: { classId: true },
  })).map((row) => row.classId) : [];
  const staff = ctx.permissions.has('lms.manage_material') || ctx.permissions.has('lms.grade') || ctx.permissions.has('system.manage');
  const rows = await prisma.assignment.findMany({
    where: {
      ...(staff ? { class: classScopeForViewer(ctx, true) ?? {} } : { classId: { in: studentClassIds } }),
      ...(search ? { title: { contains: search, mode: 'insensitive' } } : {}),
    },
    orderBy: [{ dueAt: 'asc' }, { createdAt: 'desc' }],
    take: 200,
    select: {
      id: true,
      classId: true,
      title: true,
      skill: true,
      description: true,
      attachment: true,
      dueAt: true,
      maxScore: true,
      class: { select: { id: true, code: true, name: true } },
      submissions: staff ? {
        select: {
          id: true,
          enrollmentId: true,
          submittedAt: true,
          isLate: true,
          score: true,
          teacherFeedback: true,
          fileName: true,
          textAnswer: true,
          gradedById: true,
          gradedAt: true,
          aiDraftFeedback: true,
          enrollment: { select: { student: { select: { studentCode: true, user: { select: { fullName: true } } } } } },
        },
        orderBy: { submittedAt: 'desc' },
      } : undefined,
    },
  });
  if (staff) return rows;
  const enrollmentIds = student ? (await prisma.enrollment.findMany({
    where: { studentId: student.id, status: { in: VIEWABLE_ENROLLMENT_STATUSES } },
    select: { id: true },
  })).map((row) => row.id) : [];
  const submissions = enrollmentIds.length ? await prisma.submission.findMany({
    where: { assignmentId: { in: rows.map((row) => row.id) }, enrollmentId: { in: enrollmentIds } },
    select: { id: true, assignmentId: true, enrollmentId: true, submittedAt: true, isLate: true, score: true, teacherFeedback: true, gradedAt: true, fileName: true, textAnswer: true, aiDraftFeedback: true },
  }) : [];
  const byAssignment = new Map(submissions.map((row) => [row.assignmentId, row]));
  return rows.map((row) => ({ ...row, submissions: byAssignment.has(row.id) ? [byAssignment.get(row.id)!] : [] }));
}

export async function getAssignmentForStudent(ctx: AuthContext, assignmentId: string) {
  if (!ctx.permissions.has('lms.submit')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xem chi tiết bài nộp');
  const assignment = await prisma.assignment.findUnique({
    where: { id: assignmentId },
    select: {
      id: true,
      classId: true,
      title: true,
      skill: true,
      description: true,
      attachment: true,
      dueAt: true,
      maxScore: true,
      class: { select: { id: true, name: true, code: true } },
    },
  });
  if (!assignment) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy bài tập');
  await activeEnrollmentForClass(ctx.id, assignment.classId);
  return assignment;
}

export async function getAssignmentAttachment(ctx: AuthContext, assignmentId: string) {
  const assignment = await prisma.assignment.findUnique({
    where: { id: assignmentId },
    select: { attachment: true, title: true, classId: true },
  });
  if (!assignment) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy tệp đề bài');
  await assertAssignmentViewer(ctx, assignment.classId);
  if (!assignment.attachment) throw new AppError(404, 'NOT_FOUND', 'Bài tập không có tệp đính kèm');
  return assignment;
}

export async function updateAssignment(ctx: AuthContext, assignmentId: string, input: UpdateAssignmentInput, req: Request) {
  const assignment = await assignmentForStaff(ctx, assignmentId);
  const before = {
    title: assignment.title,
    skill: assignment.skill,
    description: assignment.description,
    dueAt: assignment.dueAt.toISOString(),
    maxScore: Number(assignment.maxScore),
  };
  const row = await prisma.$transaction(async (tx) => {
    const saved = await tx.assignment.update({
      where: { id: assignmentId },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.skill !== undefined ? { skill: input.skill as SkillType } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.dueAt !== undefined ? { dueAt: new Date(input.dueAt) } : {}),
        ...(input.maxScore !== undefined ? { maxScore: input.maxScore } : {}),
      },
      select: { id: true, classId: true, title: true, skill: true, description: true, dueAt: true, maxScore: true },
    });
    await auditInTx(tx, ctx.id, 'LMS_ASSIGNMENT_UPDATED', 'Assignment', assignmentId, before, {
      title: saved.title,
      skill: saved.skill,
      description: saved.description,
      dueAt: saved.dueAt.toISOString(),
      maxScore: Number(saved.maxScore),
    }, metaFromRequest(req));
    return saved;
  });
  return row;
}

export async function deleteAssignment(ctx: AuthContext, assignmentId: string, req: Request) {
  const assignment = await assignmentForStaff(ctx, assignmentId);
  if (assignment.submissions.length) throw new AppError(409, 'ASSIGNMENT_HAS_SUBMISSIONS', 'Không thể xóa bài tập đã có bài nộp');
  await prisma.$transaction(async (tx) => {
    await tx.assignment.delete({ where: { id: assignmentId } });
    await auditInTx(tx, ctx.id, 'LMS_ASSIGNMENT_DELETED', 'Assignment', assignmentId, {
      title: assignment.title,
      classId: assignment.classId,
      dueAt: assignment.dueAt.toISOString(),
    }, undefined, metaFromRequest(req));
  });
  if (assignment.attachment) await removeStoredFile(assignment.attachment);
  return { id: assignmentId };
}

export async function submitAssignment(ctx: AuthContext, assignmentId: string, input: SubmitAssignmentInput, file: VerifiedUpload | undefined, req: Request) {
  assertStudentPermission(ctx);
  const assignment = await prisma.assignment.findUnique({
    where: { id: assignmentId },
    select: { id: true, classId: true, dueAt: true, maxScore: true },
  });
  if (!assignment) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy bài tập');
  const enrollment = await activeEnrollmentForClass(ctx.id, assignment.classId);
  if (!file && !input.textAnswer?.trim()) throw new AppError(400, 'VALIDATION_ERROR', 'Nộp bài cần có nội dung hoặc tệp');
  const existing = await prisma.submission.findUnique({
    where: { assignmentId_enrollmentId: { assignmentId, enrollmentId: enrollment.id } },
    select: { id: true, gradedAt: true, filePath: true, fileName: true, textAnswer: true, score: true, teacherFeedback: true },
  });
  if (existing?.gradedAt) throw new AppError(409, 'SUBMISSION_ALREADY_GRADED', 'Bài đã được chấm; không thể nộp lại');

  const now = new Date();
  const isLate = now > assignment.dueAt;
  const id = existing?.id ?? randomUUID();
  const filePath = file ? await persistUpload('submissions', file, randomUUID()) : existing?.filePath ?? null;
  const fileName = file ? file.fileName : existing?.fileName ?? null;
  const nextTextAnswer = input.textAnswer?.trim() || null;
  try {
    const row = await prisma.$transaction(async (tx) => {
      const saved = existing
        ? await tx.submission.update({
          where: { id },
          data: { textAnswer: nextTextAnswer, filePath, fileName, submittedAt: now, isLate },
          select: { id: true, assignmentId: true, enrollmentId: true, textAnswer: true, filePath: true, fileName: true, submittedAt: true, isLate: true, score: true, teacherFeedback: true, gradedAt: true },
        })
        : await tx.submission.create({
          data: { id, assignmentId, enrollmentId: enrollment.id, textAnswer: nextTextAnswer, filePath, fileName, submittedAt: now, isLate },
          select: { id: true, assignmentId: true, enrollmentId: true, textAnswer: true, filePath: true, fileName: true, submittedAt: true, isLate: true, score: true, teacherFeedback: true, gradedAt: true },
        });
      await auditInTx(tx, ctx.id, existing ? 'LMS_SUBMISSION_UPDATED' : 'LMS_SUBMISSION_CREATED', 'Submission', id, existing ? {
        textAnswer: existing.textAnswer,
        fileName: existing.fileName,
      } : undefined, {
        assignmentId,
        enrollmentId: enrollment.id,
        textAnswer: saved.textAnswer,
        fileName: saved.fileName,
        submittedAt: saved.submittedAt.toISOString(),
        isLate: saved.isLate,
      }, metaFromRequest(req));
      return saved;
    });
    if (file && existing?.filePath && existing.filePath !== filePath) await removeStoredFile(existing.filePath);
    return row;
  } catch (error) {
    if (file && filePath !== existing?.filePath) await removeStoredFile(filePath);
    throw error;
  }
}

export async function getSubmissionForDownload(ctx: AuthContext, submissionId: string) {
  const submission = await prisma.submission.findUnique({
    where: { id: submissionId },
    select: {
      id: true,
      assignmentId: true,
      enrollmentId: true,
      filePath: true,
      fileName: true,
      assignment: { select: { classId: true, class: { select: classStaffScope() } } },
      enrollment: { select: { student: { select: { userId: true } } } },
    },
  });
  if (!submission) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy bài nộp');
  if (!submission.filePath) throw new AppError(404, 'NOT_FOUND', 'Bài nộp không có tệp đính kèm');
  const staff = ctx.permissions.has('lms.grade') || ctx.permissions.has('system.manage');
  if (staff) {
    assertStaffGrade(ctx, {
      branchId: submission.assignment.class.branchId,
      mainTeacherUserId: submission.assignment.class.mainTeacher.userId,
      assistantTeacherUserId: submission.assignment.class.assistantTeacher?.userId ?? null,
    });
  } else {
    assertStudentPermission(ctx);
    const enrollment = await findActiveEnrollment(ctx.id, submission.assignment.classId);
    if (!enrollment || enrollment.id !== submission.enrollmentId) {
      throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền tải bài nộp này');
    }
  }
  return submission;
}

export async function gradeSubmission(ctx: AuthContext, submissionId: string, input: GradeSubmissionInput, req: Request) {
  const submission = await prisma.submission.findUnique({
    where: { id: submissionId },
    select: {
      id: true,
      assignmentId: true,
      enrollmentId: true,
      score: true,
      teacherFeedback: true,
      gradedById: true,
      gradedAt: true,
      assignment: { select: { maxScore: true, class: { select: classStaffScope() } } },
    },
  });
  if (!submission) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy bài nộp');
  if (!ctx.permissions.has('lms.grade')) throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền chấm bài');
  assertStaffGrade(ctx, {
    branchId: submission.assignment.class.branchId,
    mainTeacherUserId: submission.assignment.class.mainTeacher.userId,
    assistantTeacherUserId: submission.assignment.class.assistantTeacher?.userId ?? null,
  });
  const score = roundScore(input.score);
  if (score > Number(submission.assignment.maxScore)) {
    throw new AppError(400, 'SCORE_EXCEEDS_MAX', `Điểm không được vượt quá ${Number(submission.assignment.maxScore)}`);
  }
  const before = {
    score: submission.score === null ? null : Number(submission.score),
    teacherFeedback: submission.teacherFeedback,
    gradedById: submission.gradedById,
    gradedAt: submission.gradedAt?.toISOString() ?? null,
  };
  return prisma.$transaction(async (tx) => {
    const saved = await tx.submission.update({
      where: { id: submissionId },
      data: {
        score,
        teacherFeedback: input.teacherFeedback?.trim() || null,
        gradedById: ctx.id,
        gradedAt: new Date(),
      },
      select: { id: true, assignmentId: true, enrollmentId: true, score: true, teacherFeedback: true, gradedById: true, gradedAt: true, isLate: true },
    });
    await auditInTx(tx, ctx.id, 'LMS_SUBMISSION_GRADED', 'Submission', submissionId, before, {
      assignmentId: saved.assignmentId,
      enrollmentId: saved.enrollmentId,
      score: Number(saved.score),
      teacherFeedback: saved.teacherFeedback,
      gradedById: saved.gradedById,
      gradedAt: saved.gradedAt?.toISOString() ?? null,
    }, metaFromRequest(req));
    return saved;
  });
}
