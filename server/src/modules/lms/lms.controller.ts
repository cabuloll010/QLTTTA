import type { Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { sendSuccess, AppError } from '../../utils/apiResponse';
import type { AuthContext } from '../../middlewares/auth';
import { resolveStoredFile, verifyUploadedFile } from '../../middlewares/upload';
import {
  createAssignment,
  createMaterial,
  deleteAssignment,
  deleteMaterial,
  getAssignmentAttachment,
  getAssignmentForStudent,
  getMaterialForDownload,
  getSubmissionForDownload,
  gradeSubmission,
  listAssignments,
  listMaterials,
  listSessions,
  submitAssignment,
  updateAssignment,
} from './lms.service';
import type {
  CreateAssignmentInput,
  CreateMaterialInput,
  GradeSubmissionInput,
  SubmitAssignmentInput,
  UpdateAssignmentInput,
} from './lms.schema';

function ctx(req: Request): AuthContext {
  if (!req.auth) throw new Error('LMS controller requires authentication');
  return req.auth;
}
function param(req: Request, name: string): string {
  const value = req.params[name];
  return Array.isArray(value) ? value[0] : value ?? '';
}

function sendPrivateDownload(res: Response, absolutePath: string, fileName: string, mimeType: string) {
  if (!fs.existsSync(absolutePath)) throw new AppError(404, 'FILE_NOT_FOUND', 'Tệp không còn tồn tại trên máy chủ');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Type', mimeType);
  res.setHeader('Content-Disposition', `attachment; filename="${path.basename(fileName).replace(/[\r\n"\\]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(path.basename(fileName))}`);
  res.sendFile(absolutePath);
}

const EXT_MIME: Record<string, string> = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
  mp3: 'audio/mpeg', wav: 'audio/wav', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};
function mimeFromStoredPath(storedPath: string): string {
  const ext = path.extname(storedPath).slice(1).toLowerCase();
  const mime = EXT_MIME[ext];
  if (!mime) throw new AppError(400, 'INVALID_FILE_PATH', 'Định dạng tệp không hợp lệ');
  return mime;
}

export async function sessionsController(req: Request, res: Response) {
  const search = typeof req.query.search === 'string' ? req.query.search : undefined;
  sendSuccess(res, { sessions: await listSessions(ctx(req), search) });
}
export async function materialsController(req: Request, res: Response) {
  const sessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId : undefined;
  sendSuccess(res, { materials: await listMaterials(ctx(req), sessionId) });
}
export async function createMaterialController(req: Request, res: Response) {
  const file = await verifyUploadedFile(req.file);
  sendSuccess(res, { material: await createMaterial(ctx(req), req.body as CreateMaterialInput, file, req) }, undefined, 201);
}
export async function deleteMaterialController(req: Request, res: Response) {
  sendSuccess(res, { material: await deleteMaterial(ctx(req), param(req, 'materialId'), req) });
}
export async function downloadMaterialController(req: Request, res: Response) {
  const material = await getMaterialForDownload(ctx(req), param(req, 'materialId'));
  sendPrivateDownload(res, resolveStoredFile(material.storagePath), material.fileName, material.mimeType);
}
export async function assignmentsController(req: Request, res: Response) {
  const search = typeof req.query.search === 'string' ? req.query.search : undefined;
  sendSuccess(res, { assignments: await listAssignments(ctx(req), search) });
}
export async function createAssignmentController(req: Request, res: Response) {
  const attachment = req.file ? await verifyUploadedFile(req.file) : undefined;
  sendSuccess(res, { assignment: await createAssignment(ctx(req), req.body as CreateAssignmentInput, attachment, req) }, undefined, 201);
}
export async function getAssignmentController(req: Request, res: Response) {
  sendSuccess(res, { assignment: await getAssignmentForStudent(ctx(req), param(req, 'assignmentId')) });
}
export async function updateAssignmentController(req: Request, res: Response) {
  sendSuccess(res, { assignment: await updateAssignment(ctx(req), param(req, 'assignmentId'), req.body as UpdateAssignmentInput, req) });
}
export async function deleteAssignmentController(req: Request, res: Response) {
  sendSuccess(res, { assignment: await deleteAssignment(ctx(req), param(req, 'assignmentId'), req) });
}
export async function downloadAssignmentController(req: Request, res: Response) {
  const assignment = await getAssignmentAttachment(ctx(req), param(req, 'assignmentId'));
  const fileName = path.basename(assignment.attachment!);
  sendPrivateDownload(res, resolveStoredFile(assignment.attachment!), fileName, mimeFromStoredPath(assignment.attachment!));
}
export async function submitAssignmentController(req: Request, res: Response) {
  const file = req.file ? await verifyUploadedFile(req.file) : undefined;
  sendSuccess(res, { submission: await submitAssignment(ctx(req), param(req, 'assignmentId'), req.body as SubmitAssignmentInput, file, req) }, undefined, 201);
}
export async function downloadSubmissionController(req: Request, res: Response) {
  const submission = await getSubmissionForDownload(ctx(req), param(req, 'submissionId'));
  sendPrivateDownload(res, resolveStoredFile(submission.filePath!), submission.fileName ?? path.basename(submission.filePath!), mimeFromStoredPath(submission.filePath!));
}
export async function gradeSubmissionController(req: Request, res: Response) {
  sendSuccess(res, { submission: await gradeSubmission(ctx(req), param(req, 'submissionId'), req.body as GradeSubmissionInput, req) });
}
