/**
 * M1 搭子账号与只读恢复界面层的类型契约（对齐 C 组冻结接口与 M0 RecoveryOverviewData）。
 */
import type { RecoveryOverviewData } from '@/domain/dazi/recoveryContract';

export type AccountAuthPurpose = 'auth' | 'login' | 'register' | 'recover';
export type AccountPurpose = AccountAuthPurpose | 'revoke';

export interface AccountIdentity {
  subject: string;
  deviceId: string;
  maskedEmail: string;
}

export interface AccountClientState {
  configured: boolean;
  busy: boolean;
  restoring: boolean;
  identity: AccountIdentity | null;
  overview: RecoveryOverviewData | null;
  error: string | null;
}

export interface RequestCodeResult {
  challengeId: string;
  expiresAt: number;
  retryAfterSeconds: number;
}

export interface AccountClient {
  getState(): AccountClientState;
  subscribe(listener: () => void): () => void;
  restore(): Promise<void>;
  requestCode(email: string, purpose: AccountPurpose): Promise<RequestCodeResult>;
  verifyCode(challengeId: string, code: string): Promise<void>;
  refreshOverview(): Promise<void>;
  revokeDevice(targetDeviceId: string, challengeId: string, code: string): Promise<void>;
  logout(): Promise<void>;
}

export interface CodeChallengeState {
  challengeId: string;
  expiresAt: number;
  email: string;
  purpose: AccountPurpose;
}
