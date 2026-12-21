import type { Request, Response } from 'express';
import { sendSuccess } from '../../utils/apiResponse';
import type { AuthContext } from '../../middlewares/auth';
import type { CertificateListQuery } from './certificates.schema';
import { downloadCertificate, issueCertificate, listCertificates, revokeCertificate } from './certificates.service';
const ctx = (req: Request): AuthContext => { if (!req.auth) throw new Error('Certificate controller requires authentication'); return req.auth; };
const param = (req: Request, name: string) => { const value = req.params[name]; return Array.isArray(value) ? value[0] : value ?? ''; };
export async function listCertificatesController(req: Request, res: Response) {
  const q = (req.validatedQuery ?? {}) as CertificateListQuery;
  const result = await listCertificates(ctx(req), q);
  sendSuccess(res, { rows: result.rows }, { page: q.page, limit: q.limit, total: result.total, totalPages: Math.max(1, Math.ceil(result.total / q.limit)) });
}
export async function issueCertificateController(req: Request, res: Response) {
  const body = req.body as { enrollmentId: string };
  sendSuccess(res, { certificate: await issueCertificate(ctx(req), body.enrollmentId, req) }, undefined, 201);
}
export async function revokeCertificateController(req: Request, res: Response) {
  const body = req.body as { reason: string };
  sendSuccess(res, { certificate: await revokeCertificate(ctx(req), param(req, 'id'), body.reason, req) });
}
export async function downloadCertificateController(req: Request, res: Response) {
  const file = await downloadCertificate(ctx(req), param(req, 'id'));
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${file.fileName}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(file.bytes);
}
