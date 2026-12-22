import type { Request, Response } from 'express';
import type { AuthContext } from '../../middlewares/auth';
import { sendSuccess } from '../../utils/apiResponse';
import { createKnowledge, deleteKnowledge, listKnowledge, ragChat, updateKnowledge } from './ai.service';
import { askTextToSql, listSampleQuestions } from './textToSql.service';
import { draftWritingFeedback } from './writing.service';
import { generateQuestions } from './questionGen.service';
import { ocrAttendanceSheet, ocrPaymentReceipt } from './ocr.service';
import { forecastOperations, listDropoutCandidates, listPlacementAttempts, makePlacementRoadmap, scoreDropoutRisk } from './analytics.service';
import type { KnowledgeCreateInput, KnowledgeListQuery, KnowledgeUpdateInput, QuestionGenInput } from './ai.schema';
import type { VerifiedUpload } from '../../middlewares/upload';

function ctx(req: Request): AuthContext {
  if (!req.auth) throw new Error('AI controller requires authentication');
  return req.auth;
}
function param(req: Request, key: string): string {
  const value = req.params[key];
  return Array.isArray(value) ? value[0] : value ?? '';
}

export async function knowledgeListController(req: Request, res: Response) {
  const result = await listKnowledge(ctx(req), (req.validatedQuery ?? {}) as KnowledgeListQuery);
  sendSuccess(res, { documents: result.rows }, result.meta);
}
export async function knowledgeCreateController(req: Request, res: Response) {
  sendSuccess(res, { document: await createKnowledge(ctx(req), req.body as KnowledgeCreateInput, req) }, undefined, 201);
}
export async function knowledgeUpdateController(req: Request, res: Response) {
  sendSuccess(res, { document: await updateKnowledge(ctx(req), param(req, 'documentId'), req.body as KnowledgeUpdateInput, req) });
}
export async function knowledgeDeleteController(req: Request, res: Response) {
  sendSuccess(res, { document: await deleteKnowledge(ctx(req), param(req, 'documentId'), req) });
}
export async function chatController(req: Request, res: Response) {
  const input = req.body as { question: string };
  sendSuccess(res, await ragChat(ctx(req), input.question));
}
export async function textToSqlController(req: Request, res: Response) {
  const input = req.body as { question: string };
  sendSuccess(res, await askTextToSql(ctx(req), input.question));
}
export async function textToSqlSamplesController(_req: Request, res: Response) {
  sendSuccess(res, { samples: listSampleQuestions() });
}
export async function writingDraftController(req: Request, res: Response) {
  const input = req.body as { submissionId: string };
  sendSuccess(res, { submission: await draftWritingFeedback(ctx(req), input.submissionId) });
}
export async function questionGenController(req: Request, res: Response) {
  sendSuccess(res, await generateQuestions(ctx(req), req.body as QuestionGenInput, req), undefined, 201);
}
export async function receiptOcrController(req: Request, res: Response) {
  sendSuccess(res, await ocrPaymentReceipt(ctx(req), param(req, 'paymentId'), req.verifiedUpload as VerifiedUpload, req));
}
export async function attendanceOcrController(req: Request, res: Response) {
  sendSuccess(res, await ocrAttendanceSheet(ctx(req), req.verifiedUpload as VerifiedUpload, req), undefined, 201);
}
export async function roadmapController(req: Request, res: Response) {
  sendSuccess(res, { roadmap: await makePlacementRoadmap(ctx(req), (req.body as { placementAttemptId: string }).placementAttemptId, req) });
}
export async function dropoutController(req: Request, res: Response) {
  sendSuccess(res, { risk: await scoreDropoutRisk(ctx(req), (req.body as { enrollmentId: string }).enrollmentId, req) });
}
export async function forecastController(req: Request, res: Response) {
  sendSuccess(res, { forecast: await forecastOperations(ctx(req), req.validatedQuery as { branchId?: string; months: number }, req) });
}
export async function placementAttemptsController(req: Request, res: Response) {
  sendSuccess(res, { attempts: await listPlacementAttempts(ctx(req)) });
}
export async function dropoutCandidatesController(req: Request, res: Response) {
  sendSuccess(res, { enrollments: await listDropoutCandidates(ctx(req)) });
}
