import type { Request, Response } from 'express';
import { sendSuccess } from '../../utils/apiResponse';
import {
  clearRefreshCookie,
  changePassword,
  disableTwoFactor,
  enableTwoFactor,
  getMe,
  getTwoFactorStatus,
  login,
  logout,
  logoutAll,
  refresh,
  setRefreshCookie,
  startTwoFactorSetup,
  verifyLoginTwoFactor,
  type PublicUser,
} from './auth.service';
import type {
  ChangePasswordInput,
  LoginInput,
  TwoFactorCodeInput,
  TwoFactorDisableInput,
  TwoFactorVerifyLoginInput,
} from './auth.schema';

export async function loginController(req: Request, res: Response): Promise<void> {
  const input = req.body as LoginInput;
  const result = await login({ email: input.email, password: input.password, req });
  if ('requiresTwoFactor' in result) {
    sendSuccess(res, { requiresTwoFactor: true, challengeToken: result.challengeToken });
    return;
  }
  setRefreshCookie(res, result.refreshToken);
  sendSuccess(res, { accessToken: result.accessToken, user: result.user });
}

export async function verifyTwoFactorLoginController(req: Request, res: Response): Promise<void> {
  const input = req.body as TwoFactorVerifyLoginInput;
  const result = await verifyLoginTwoFactor({
    challengeToken: input.challengeToken,
    code: input.code,
    req,
  });
  setRefreshCookie(res, result.refreshToken);
  sendSuccess(res, { accessToken: result.accessToken, user: result.user });
}

export async function twoFactorSetupController(req: Request, res: Response): Promise<void> {
  const result = await startTwoFactorSetup(req);
  sendSuccess(res, result);
}

export async function twoFactorEnableController(req: Request, res: Response): Promise<void> {
  const input = req.body as TwoFactorCodeInput;
  const result = await enableTwoFactor(req, input.code);
  sendSuccess(res, { enabled: true, backupCodes: result.backupCodes });
}

export async function twoFactorDisableController(req: Request, res: Response): Promise<void> {
  const input = req.body as TwoFactorDisableInput;
  await disableTwoFactor(req, { password: input.password, code: input.code });
  clearRefreshCookie(res);
  sendSuccess(res, { enabled: false });
}

export async function twoFactorStatusController(req: Request, res: Response): Promise<void> {
  const status = await getTwoFactorStatus(req);
  sendSuccess(res, status);
}

export async function refreshController(req: Request, res: Response): Promise<void> {
  try {
    const result = await refresh(req);
    setRefreshCookie(res, result.refreshToken);
    sendSuccess(res, { accessToken: result.accessToken, user: result.user });
  } catch (error) {
    clearRefreshCookie(res);
    throw error;
  }
}

export async function logoutController(req: Request, res: Response): Promise<void> {
  await logout(req, res);
  sendSuccess(res, { loggedOut: true });
}

export async function logoutAllController(req: Request, res: Response): Promise<void> {
  await logoutAll(req, res);
  sendSuccess(res, { loggedOutAll: true });
}

export function meController(req: Request, res: Response): void {
  const user: PublicUser = getMe(req);
  sendSuccess(res, { user });
}

export async function changePasswordController(req: Request, res: Response): Promise<void> {
  const input = req.body as ChangePasswordInput;
  await changePassword(req, res, { currentPassword: input.currentPassword, newPassword: input.newPassword });
  sendSuccess(res, { changed: true });
}
