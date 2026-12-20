/**
 * 搭子正式身份服务纯传输契约（POST /v3/account）。
 *
 * 约定边界：
 * 1. 本文件仅包含纯 TypeScript 传输类型与常量，不包含运行时逻辑或上层依赖。
 * 2. 所有时间字段均为 epoch 毫秒。
 * 3. 命令体严禁携带客户端自报身份、设备 ID、会话 ID 或会员权益字段。
 */
import type { RecoveryPlatform } from './recoveryContract';

export const ACCOUNT_ENDPOINT = '/v3/account' as const;

export const ACCOUNT_PUBLIC_CODE_PURPOSES = ['auth', 'login', 'register', 'recover'] as const;
export type AccountPublicCodePurpose = (typeof ACCOUNT_PUBLIC_CODE_PURPOSES)[number];

export const ACCOUNT_CODE_PURPOSES = ['auth', 'login', 'register', 'recover', 'revoke'] as const;
export type AccountCodePurpose = (typeof ACCOUNT_CODE_PURPOSES)[number];

export const ACCOUNT_PLATFORMS = ['ios', 'android'] as const;
export type AccountPlatform = RecoveryPlatform;

export type AccountSession = {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  subject: string;
  deviceId: string;
  maskedEmail: string;
};

export type RequestCodeCommand = {
  type: 'requestCode';
  email: string;
  purpose: AccountCodePurpose;
};

export type VerifyCodeCommand = {
  type: 'verifyCode';
  challengeId: string;
  code: string;
  deviceLabel: string;
  platform: AccountPlatform;
};

export type RefreshCommand = {
  type: 'refresh';
  refreshToken: string;
};

export type LogoutCommand = {
  type: 'logout';
};

export type RevokeDeviceCommand = {
  type: 'revokeDevice';
  targetDeviceId: string;
  challengeId: string;
  code: string;
};

export type AccountCommand =
  RequestCodeCommand | VerifyCodeCommand | RefreshCommand | LogoutCommand | RevokeDeviceCommand;

export type RequestCodeData = {
  challengeId: string;
  expiresAt: number;
  retryAfterSeconds: number;
};

export type DoneData = {
  done: true;
};

export type AccountSuccessResponse<TData> = {
  ok: true;
  data: TData;
};

export type AccountErrorCode =
  | 'VALIDATION_ERROR'
  | 'FORBIDDEN_IDENTITY_FIELD'
  | 'INVALID_CODE'
  | 'CODE_EXPIRED'
  | 'TOO_MANY_ATTEMPTS'
  | 'PURPOSE_MISMATCH'
  | 'RATE_LIMITED'
  | 'SESSION_EXPIRED'
  | 'EMAIL_MISMATCH'
  | 'ACCOUNT_ALREADY_EXISTS'
  | 'ACCOUNT_NOT_AVAILABLE'
  | 'DEVICE_NOT_FOUND'
  | 'CANNOT_REVOKE_CURRENT_DEVICE'
  | 'DELIVERY_FAILED';

export type AccountErrorResponse = {
  ok: false;
  code: AccountErrorCode;
  error: string;
};

export type AccountResponse<TData = unknown> = AccountSuccessResponse<TData> | AccountErrorResponse;
