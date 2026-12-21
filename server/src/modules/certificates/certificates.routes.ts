import { Router, type Request, type Response } from 'express';
import { authenticate } from '../../middlewares/auth';
import { asyncHandler } from '../../middlewares/errorHandler';
import { requirePermission } from '../../middlewares/rbac';
import { rateLimit } from '../../middlewares/rateLimit';
import { validateBody } from '../../middlewares/validate';
import { validateQuery } from '../../middlewares/validateQuery';
import { AppError, sendSuccess } from '../../utils/apiResponse';
import { certificateIssueSchema, certificateListQuerySchema, certificateRevokeSchema } from './certificates.schema';
import { downloadCertificateController, issueCertificateController, listCertificatesController, revokeCertificateController } from './certificates.controller';
import { getPublicCertificate, listEligibleEnrollments } from './certificates.service';

export const certificatesRouter = Router();
certificatesRouter.use(authenticate);
/** @openapi
 * /api/certificates:
 *   get:
 *     summary: Danh sách chứng chỉ trong phạm vi chi nhánh/người dùng
 *     tags: [Chứng chỉ]
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: query, name: q, schema: { type: string } }
 *       - { in: query, name: status, schema: { type: string, enum: [VALID, REVOKED] } }
 *       - { in: query, name: page, schema: { type: integer, default: 1 } }
 *       - { in: query, name: limit, schema: { type: integer, default: 20 } }
 *     responses: { 200: { description: Danh sách chứng chỉ } }
 */
certificatesRouter.get('/', requirePermission('certificate.view'), validateQuery(certificateListQuerySchema), asyncHandler(listCertificatesController));
/** @openapi
 * /api/certificates/issue:
 *   post:
 *     summary: Xét điều kiện tốt nghiệp và cấp chứng chỉ PDF gắn QR
 *     tags: [Chứng chỉ]
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { type: object, required: [enrollmentId], properties: { enrollmentId: { type: string, format: uuid } } }
 *     responses:
 *       201: { description: Chứng chỉ đã cấp kèm mã xác thực và đường dẫn PDF }
 *       409: { description: GRADUATION_REQUIREMENTS_NOT_MET | ENROLLMENT_NOT_COMPLETED | GRADES_INCOMPLETE | CERTIFICATE_EXISTS }
 *       403: { description: FORBIDDEN }
 */
certificatesRouter.post('/issue', requirePermission('certificate.issue'), validateBody(certificateIssueSchema), asyncHandler(issueCertificateController));
/** @openapi
 * /api/certificates/{id}/revoke:
 *   post:
 *     summary: Thu hồi chứng chỉ đã cấp
 *     tags: [Chứng chỉ]
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: id, required: true, schema: { type: string, format: uuid } }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { type: object, required: [reason], properties: { reason: { type: string } } }
 *     responses: { 200: { description: Chứng chỉ đã chuyển sang REVOKED }, 409: { description: CERTIFICATE_ALREADY_REVOKED } }
 */
certificatesRouter.post('/:id/revoke', requirePermission('certificate.revoke'), validateBody(certificateRevokeSchema), asyncHandler(revokeCertificateController));
certificatesRouter.get('/:id/download', requirePermission('certificate.view'), asyncHandler(downloadCertificateController));
/** @openapi
 * /api/certificates/eligible-enrollments:
 *   get:
 *     summary: Danh sách ghi danh đã hoàn thành lớp kèm dữ liệu xét tốt nghiệp
 *     tags: [Chứng chỉ]
 *     security: [{ bearerAuth: [] }]
 *     responses: { 200: { description: Ứng viên xét chứng chỉ và trạng thái đủ điều kiện } }
 */
certificatesRouter.get('/eligible-enrollments', requirePermission('certificate.view'), asyncHandler(async (req, res) => {
  const rows = await listEligibleEnrollments(req.auth!);
  sendSuccess(res, { rows });
}));
// Public verification is mounted separately at /api/public/certificates/:code.
export async function publicCertificateController(req: Request, res: Response) {
  const code = String((Array.isArray(req.params.code) ? req.params.code[0] : req.params.code) ?? '').trim();
  if (!/^[A-Za-z0-9-]{4,80}$/.test(code)) throw new AppError(400, 'VALIDATION_ERROR', 'Mã tra cứu chứng chỉ không hợp lệ');
  const data = await getPublicCertificate(code);
  if (!data) { sendSuccess(res, { valid: false, certificate: null }); return; }
  sendSuccess(res, { valid: data.status === 'VALID', certificate: data });
}
export const publicCertificateRouter = Router();
publicCertificateRouter.get('/certificates/:code', rateLimit({ keyPrefix: 'public:cert-verify', windowSeconds: 10 * 60, max: 30 }), asyncHandler(publicCertificateController));
