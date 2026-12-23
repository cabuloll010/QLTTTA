import { z } from 'zod';

export const loginSchema = z.object({
  email: z
    .string({ message: 'Email là bắt buộc' })
    .trim()
    .toLowerCase()
    .max(254, 'Email quá dài')
    .pipe(z.email({ message: 'Email không hợp lệ' })),
  password: z
    .string({ message: 'Mật khẩu là bắt buộc' })
    .min(1, 'Mật khẩu là bắt buộc')
    .max(128, 'Mật khẩu quá dài'),
});

export type LoginInput = z.infer<typeof loginSchema>;

export const twoFactorCodeSchema = z.object({
  code: z.string({ message: 'Mã xác thực là bắt buộc' }).trim().min(6, 'Mã xác thực phải có 6 chữ số').max(20, 'Mã xác thực quá dài'),
});

export const twoFactorDisableSchema = z.object({
  password: z.string({ message: 'Mật khẩu là bắt buộc' }).min(1, 'Mật khẩu là bắt buộc').max(128, 'Mật khẩu quá dài'),
  code: z.string({ message: 'Mã xác thực là bắt buộc' }).trim().min(6, 'Mã xác thực là bắt buộc').max(20, 'Mã xác thực quá dài'),
});

export const twoFactorVerifyLoginSchema = z.object({
  challengeToken: z.string({ message: 'Thiếu phiên xác thực 2FA' }).min(10, 'Phiên xác thực 2FA không hợp lệ'),
  code: z.string({ message: 'Mã xác thực là bắt buộc' }).trim().min(6, 'Mã xác thực là bắt buộc').max(20, 'Mã xác thực quá dài'),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string({ message: 'Mật khẩu hiện tại là bắt buộc' }).min(1, 'Mật khẩu hiện tại là bắt buộc').max(128, 'Mật khẩu quá dài'),
    newPassword: z
      .string({ message: 'Mật khẩu mới là bắt buộc' })
      .min(10, 'Mật khẩu mới phải có ít nhất 10 ký tự')
      .max(128, 'Mật khẩu quá dài')
      .regex(/[A-Z]/, 'Mật khẩu mới phải có ít nhất một chữ hoa')
      .regex(/[a-z]/, 'Mật khẩu mới phải có ít nhất một chữ thường')
      .regex(/[0-9]/, 'Mật khẩu mới phải có ít nhất một chữ số'),
  })
  .refine((value) => value.currentPassword !== value.newPassword, {
    message: 'Mật khẩu mới phải khác mật khẩu hiện tại',
    path: ['newPassword'],
  });

export type TwoFactorCodeInput = z.infer<typeof twoFactorCodeSchema>;
export type TwoFactorDisableInput = z.infer<typeof twoFactorDisableSchema>;
export type TwoFactorVerifyLoginInput = z.infer<typeof twoFactorVerifyLoginSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
