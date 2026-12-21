import type { Request, Response } from 'express';
import fs from 'node:fs';
import { sendSuccess, AppError } from '../../utils/apiResponse';
import type { AuthContext } from '../../middlewares/auth';
import { resolveStoredFile } from '../../middlewares/upload';
import {
  createExam,
  createQuestion,
  deleteExam,
  deleteQuestion,
  getAttempt,
  listAttemptsForExam,
  listExams,
  listQuestions,
  logProctorEvent,
  questionAudioFor,
  saveAnswers,
  startAttempt,
  submitAttempt,
  updateExam,
  updateQuestion,
} from './exams.service';
import type { ExamCreateInput, ExamUpdateInput, ProctorEventInput, QuestionCreateInput, QuestionUpdateInput, SaveAnswersInput } from './exams.types';
import type { QuestionListQuery } from './exams.schema';
import { prisma } from '../../config/prisma';
function ctx(req: Request): AuthContext { if (!req.auth) throw new Error('Exam controller requires authentication'); return req.auth; }
function param(req: Request, key: string) { const v = req.params[key]; return Array.isArray(v) ? v[0] : v ?? ''; }
function sendAudio(req: Request, res: Response, absolutePath: string, mime: string) {
  if (!fs.existsSync(absolutePath)) throw new AppError(404, 'FILE_NOT_FOUND', 'Audio không còn trên máy chủ');
  const size = fs.statSync(absolutePath).size;
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Cache-Control', 'private, no-store'); res.setHeader('Accept-Ranges', 'bytes'); res.setHeader('Content-Type', mime);
  const range = req.headers.range;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match) { res.status(416).setHeader('Content-Range', `bytes */${size}`).end(); return; }
    const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2] || 0));
    const end = match[2] && match[1] ? Math.min(size - 1, Number(match[2])) : size - 1;
    if (start > end || start >= size || end >= size) { res.status(416).setHeader('Content-Range', `bytes */${size}`).end(); return; }
    res.status(206).setHeader('Content-Range', `bytes ${start}-${end}/${size}`).setHeader('Content-Length', String(end - start + 1));
    fs.createReadStream(absolutePath, { start, end }).pipe(res); return;
  }
  res.setHeader('Content-Length', String(size)); fs.createReadStream(absolutePath).pipe(res);
}
export async function questionListController(req: Request, res: Response) { const q = (req.validatedQuery ?? {}) as QuestionListQuery; const result = await listQuestions(ctx(req), q); sendSuccess(res, { questions: result.rows }, result.meta); }
export async function questionCreateController(req: Request, res: Response) { const audio = req.file ? await (await import('../../middlewares/upload')).verifyAudioUploadedFile(req.file) : undefined; const row = await createQuestion(ctx(req), req.body as QuestionCreateInput, audio, req); sendSuccess(res, { question: row }, undefined, 201); }
export async function questionUpdateController(req: Request, res: Response) { const audio = req.file ? await (await import('../../middlewares/upload')).verifyAudioUploadedFile(req.file) : undefined; sendSuccess(res, { question: await updateQuestion(ctx(req), param(req, 'questionId'), req.body as QuestionUpdateInput, audio, req) }); }
export async function questionDeleteController(req: Request, res: Response) { sendSuccess(res, { question: await deleteQuestion(ctx(req), param(req, 'questionId'), req) }); }
export async function examListController(req: Request, res: Response) { const type = typeof req.query.type === 'string' ? req.query.type as 'MIDTERM'|'FINAL'|'QUIZ' : undefined; const search = typeof req.query.search === 'string' ? req.query.search : undefined; sendSuccess(res, { exams: await listExams(ctx(req), { search, type }) }); }
export async function examCreateController(req: Request, res: Response) { sendSuccess(res, { exam: await createExam(ctx(req), req.body as ExamCreateInput, req) }, undefined, 201); }
export async function examUpdateController(req: Request, res: Response) { sendSuccess(res, { exam: await updateExam(ctx(req), param(req, 'examId'), req.body as ExamUpdateInput, req) }); }
export async function examDeleteController(req: Request, res: Response) { sendSuccess(res, { exam: await deleteExam(ctx(req), param(req, 'examId'), req) }); }
export async function attemptStartController(req: Request, res: Response) { const result = await startAttempt(ctx(req), param(req, 'examId'), req); sendSuccess(res, { attempt: result.attempt, resumed: result.resumed }, undefined, 201); }
export async function attemptGetController(req: Request, res: Response) { sendSuccess(res, { attempt: await getAttempt(ctx(req), param(req, 'attemptId'), req) }); }
export async function attemptSaveController(req: Request, res: Response) { sendSuccess(res, { attempt: await saveAnswers(ctx(req), param(req, 'attemptId'), req.body as SaveAnswersInput, req) }); }
export async function attemptSubmitController(req: Request, res: Response) { sendSuccess(res, { result: await submitAttempt(ctx(req), param(req, 'attemptId'), req) }); }
export async function proctorEventController(req: Request, res: Response) { sendSuccess(res, { event: await logProctorEvent(ctx(req), param(req, 'attemptId'), req.body as ProctorEventInput, req) }); }
export async function questionAudioController(req: Request, res: Response) { const found = await questionAudioFor(ctx(req), param(req, 'fileName')); sendAudio(req, res, resolveStoredFile(found.storagePath), found.mimeType); }
export async function attemptListForStudentController(req: Request, res: Response) { const student = await prisma.studentProfile.findUnique({ where: { userId: ctx(req).id }, select: { id: true } }); if (!student) throw new AppError(403, 'FORBIDDEN', 'Tài khoản hiện tại không phải học viên'); const attempts = await prisma.examAttempt.findMany({ where: { studentId: student.id, exam: { type: { in: ['MIDTERM','FINAL','QUIZ'] } } }, orderBy: { startedAt: 'desc' }, take: 100, select: { id: true, examId: true, startedAt: true, serverExpiresAt: true, submittedAt: true, autoSubmitted: true, tabSwitchCount: true, totalScore: true, exam: { select: { title: true, type: true, classId: true } } } }); sendSuccess(res, { attempts: attempts.map(a => ({ ...a, totalScore: a.totalScore === null ? null : Number(a.totalScore) })) }); }
export async function examAttemptsController(req: Request, res: Response) { sendSuccess(res, { attempts: await listAttemptsForExam(ctx(req), param(req, 'examId')) }); }
