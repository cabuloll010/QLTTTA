import { Router } from 'express';
import { authenticate } from '../../middlewares/auth';
import { asyncHandler } from '../../middlewares/errorHandler';
import { rateLimit } from '../../middlewares/rateLimit';
import { validateBody } from '../../middlewares/validate';
import {
  changePasswordController,
  loginController,
  logoutAllController,
  logoutController,
  meController,
  refreshController,
  twoFactorDisableController,
  twoFactorEnableController,
  twoFactorSetupController,
  twoFactorStatusController,
  verifyTwoFactorLoginController,
} from './auth.controller';
import {
  changePasswordSchema,
  loginSchema,
  twoFactorCodeSchema,
  twoFactorDisableSchema,
  twoFactorVerifyLoginSchema,
} from './auth.schema';

export const authRouter = Router();

/**
 * @openapi
 * /api/auth/login:
 *   post:
 *     summary: Đăng nhập bằng email và mật khẩu
 *     description: >
 *       Trả access token (JWT 15 phút) trong body và refresh token (HttpOnly cookie, path /api/auth).
 *       Sai mật khẩu 5 lần liên tiếp sẽ khóa tạm tài khoản 15 phút.
 *     tags: [Xác thực]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email, password]
 *             properties:
 *               email: { type: string, format: email, example: admin@meridian.edu.vn }
 *               password: { type: string, format: password, example: Meridian@2026 }
 *     responses:
 *       200:
 *         description: Đăng nhập thành công
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 data:
 *                   type: object
 *                   properties:
 *                     accessToken: { type: string }
 *                     user:
 *                       $ref: '#/components/schemas/AuthUser'
 *       400: { description: VALIDATION_ERROR }
 *       401: { description: INVALID_CREDENTIALS }
 *       423: { description: ACCOUNT_LOCKED }
 *       429: { description: RATE_LIMITED }
 */
authRouter.post(
  '/login',
  rateLimit({ keyPrefix: 'auth:login', windowSeconds: 15 * 60, max: 40 }),
  validateBody(loginSchema),
  asyncHandler(loginController),
);

/**
 * @openapi
 * /api/auth/refresh:
 *   post:
 *     summary: Xoay vòng refresh token và cấp access token mới
 *     description: >
 *       Đọc refresh token từ cookie HttpOnly. Token cũ bị thu hồi và cấp token mới cùng tokenFamily.
 *       Nếu token đã bị thu hồi được dùng lại, toàn bộ family bị thu hồi (reuse detection).
 *     tags: [Xác thực]
 *     responses:
 *       200:
 *         description: Cấp cặp token mới
 *       401: { description: REFRESH_TOKEN_INVALID hoặc REFRESH_TOKEN_REUSED }
 */
authRouter.post(
  '/refresh',
  rateLimit({ keyPrefix: 'auth:refresh', windowSeconds: 15 * 60, max: 120 }),
  asyncHandler(refreshController),
);

/**
 * @openapi
 * /api/auth/logout:
 *   post:
 *     summary: Đăng xuất phiên hiện tại
 *     description: Thu hồi refresh token hiện tại và xóa cookie HttpOnly.
 *     tags: [Xác thực]
 *     responses:
 *       200: { description: Đăng xuất thành công }
 */
authRouter.post('/logout', asyncHandler(logoutController));

/**
 * @openapi
 * /api/auth/logout-all:
 *   post:
 *     summary: Đăng xuất khỏi toàn bộ thiết bị
 *     tags: [Xác thực]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200: { description: Đã thu hồi tất cả phiên đăng nhập }
 *       401: { description: Thiếu hoặc sai access token }
 */
authRouter.post('/logout-all', authenticate, asyncHandler(logoutAllController));

/**
 * @openapi
 * /api/auth/me:
 *   get:
 *     summary: Thông tin người dùng hiện tại kèm vai trò và quyền động
 *     tags: [Xác thực]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Thông tin người dùng hiện tại
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 data:
 *                   type: object
 *                   properties:
 *                     user:
 *                       $ref: '#/components/schemas/AuthUser'
 *       401: { description: UNAUTHORIZED }
 */
authRouter.get('/me', authenticate, meController);

/**
 * @openapi
 * /api/auth/change-password:
 *   post:
 *     summary: Đổi mật khẩu của tài khoản đang đăng nhập
 *     description: >
 *       Yêu cầu đúng mật khẩu hiện tại. Mật khẩu mới tối thiểu 10 ký tự, có chữ hoa, chữ thường và chữ số,
 *       không trùng mật khẩu cũ. Sau khi đổi, toàn bộ phiên refresh token đang hoạt động bị thu hồi.
 *     tags: [Xác thực]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [currentPassword, newPassword]
 *             properties:
 *               currentPassword: { type: string, format: password }
 *               newPassword: { type: string, format: password, minLength: 10 }
 *     responses:
 *       200: { description: Đổi mật khẩu thành công, phiên hiện tại đã đăng xuất }
 *       400: { description: VALIDATION_ERROR hoặc INVALID_CURRENT_PASSWORD }
 *       401: { description: UNAUTHORIZED }
 *       429: { description: Vượt giới hạn thử mật khẩu }
 */
authRouter.post(
  '/change-password',
  authenticate,
  rateLimit({ keyPrefix: 'auth:change-password', windowSeconds: 15 * 60, max: 10 }),
  validateBody(changePasswordSchema),
  asyncHandler(changePasswordController),
);

/**
 * @openapi
 * /api/auth/2fa/verify-login:
 *   post:
 *     summary: Hoàn tất đăng nhập bằng mã TOTP hoặc mã dự phòng
 *     description: >
 *       Nhận challengeToken trả về từ /login khi tài khoản bật 2FA, kèm mã 6 số từ ứng dụng xác thực
 *       hoặc một mã dự phòng. Mã dự phòng dùng một lần. Quá 5 lần sai trong một challenge sẽ bị từ chối.
 *     tags: [Xác thực]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [challengeToken, code]
 *             properties:
 *               challengeToken: { type: string }
 *               code: { type: string, example: '123456' }
 *     responses:
 *       200:
 *         description: Đăng nhập thành công, đặt refresh cookie HttpOnly
 *       400: { description: VALIDATION_ERROR }
 *       401: { description: TWO_FACTOR_CHALLENGE_INVALID hoặc TWO_FACTOR_CODE_INVALID }
 *       429: { description: TWO_FACTOR_LOCKED }
 */
authRouter.post(
  '/2fa/verify-login',
  rateLimit({ keyPrefix: 'auth:2fa-verify-login', windowSeconds: 15 * 60, max: 60 }),
  validateBody(twoFactorVerifyLoginSchema),
  asyncHandler(verifyTwoFactorLoginController),
);

/**
 * @openapi
 * /api/auth/2fa/status:
 *   get:
 *     summary: Trạng thái bật/tắt 2FA của tài khoản hiện tại
 *     tags: [Xác thực]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Trạng thái 2FA (không bao giờ trả secret hoặc hash mã dự phòng)
 *       401: { description: UNAUTHORIZED }
 */
authRouter.get('/2fa/status', authenticate, asyncHandler(twoFactorStatusController));

/**
 * @openapi
 * /api/auth/2fa/setup:
 *   post:
 *     summary: Bắt đầu thiết lập 2FA TOTP (trả secret và otpauth URI một lần)
 *     tags: [Xác thực]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Secret Base32 và otpauth URI để client dựng QR
 *       401: { description: UNAUTHORIZED }
 *       409: { description: TWO_FACTOR_ALREADY_ENABLED }
 */
authRouter.post(
  '/2fa/setup',
  authenticate,
  rateLimit({ keyPrefix: 'auth:2fa-setup', windowSeconds: 15 * 60, max: 20 }),
  asyncHandler(twoFactorSetupController),
);

/**
 * @openapi
 * /api/auth/2fa/enable:
 *   post:
 *     summary: Xác nhận mã TOTP đầu tiên để bật 2FA và nhận bộ mã dự phòng
 *     description: Mã dự phòng chỉ trả về một lần duy nhất; server chỉ lưu hash bcrypt.
 *     tags: [Xác thực]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [code]
 *             properties:
 *               code: { type: string, example: '123456' }
 *     responses:
 *       200:
 *         description: 2FA đã bật kèm danh sách backupCodes
 *       400: { description: TWO_FACTOR_CODE_INVALID }
 *       409: { description: TWO_FACTOR_SETUP_REQUIRED hoặc TWO_FACTOR_ALREADY_ENABLED }
 */
authRouter.post(
  '/2fa/enable',
  authenticate,
  rateLimit({ keyPrefix: 'auth:2fa-enable', windowSeconds: 15 * 60, max: 20 }),
  validateBody(twoFactorCodeSchema),
  asyncHandler(twoFactorEnableController),
);

/**
 * @openapi
 * /api/auth/2fa/disable:
 *   post:
 *     summary: Tắt 2FA (cần mật khẩu và mã TOTP hoặc mã dự phòng)
 *     description: Thu hồi toàn bộ phiên đăng nhập hiện có sau khi tắt 2FA.
 *     tags: [Xác thực]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [password, code]
 *             properties:
 *               password: { type: string, format: password }
 *               code: { type: string, example: '123456' }
 *     responses:
 *       200: { description: 2FA đã tắt }
 *       400: { description: TWO_FACTOR_CODE_INVALID }
 *       401: { description: INVALID_CREDENTIALS }
 *       409: { description: TWO_FACTOR_NOT_ENABLED }
 */
authRouter.post(
  '/2fa/disable',
  authenticate,
  rateLimit({ keyPrefix: 'auth:2fa-disable', windowSeconds: 15 * 60, max: 20 }),
  validateBody(twoFactorDisableSchema),
  asyncHandler(twoFactorDisableController),
);
