/**
 * 搭子正式账号与 M1 只读找回服务契约类型（严格对齐冻结协议与 C/D 边界）。
 */
import type { RecoveryOverviewData } from '@/domain/dazi/recoveryContract';
import type { AccountDevicePlatform } from '@/platform/accountDevice';

export type AccountCodePurpose = 'auth' | 'login' | 'register' | 'recover' | 'revoke';

export type AccountIdentity = {
  subject: string;
  deviceId: string;
  maskedEmail: string;
};

export type AccountSession = AccountIdentity & {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
};

export type RequestCodeResult = {
  challengeId: string;
  expiresAt: number;
  retryAfterSeconds: number;
};

export type AccountState = {
  configured: boolean;
  busy: boolean;
  restoring: boolean;
  identity: AccountIdentity | null;
  overview: (RecoveryOverviewData & { epoch?: number; serverDate?: string }) | null;
  error: string | null;
};

export type AccountConfig = {
  configured: boolean;
  baseUrl: string | null;
  accountEndpoint: string | null;
  daziEndpoint: string | null;
};

export type AccountCommand =
  | { type: 'requestCode'; email: string; purpose: AccountCodePurpose }
  | {
      type: 'verifyCode';
      challengeId: string;
      code: string;
      deviceLabel: string;
      platform: AccountDevicePlatform;
    }
  | { type: 'refresh'; refreshToken: string }
  | { type: 'logout' }
  | { type: 'revokeDevice'; targetDeviceId: string; challengeId: string; code: string };

export interface AccountClient {
  getState(): AccountState;
  subscribe(listener: () => void): () => void;
  restore(): Promise<void>;
  requestCode(email: string, purpose: AccountCodePurpose): Promise<RequestCodeResult>;
  verifyCode(challengeId: string, code: string): Promise<void>;
  nest(
    request: import('@/domain/dazi/accountNest').AccountNestRequest,
    guard?: () => void,
  ): Promise<import('@/domain/dazi/accountNest').AccountNestResult>;
  recovery(
    request: import('@/domain/dazi/recoveryContract').RecoveryRequest,
    guard?: () => void,
  ): Promise<import('@/domain/dazi/recoveryContract').RecoverySuccessResponse>;
  refreshOverview(): Promise<void>;
  revokeDevice(targetDeviceId: string, challengeId: string, code: string): Promise<void>;
  logout(): Promise<void>;
}
