import type { NestCommand, NestInvite } from './nest';

// The versioned recovery endpoint owns progress, revocation and device handoff.
export type AccountNestCommand =
  | Exclude<NestCommand, { type: 'sync' | 'unshare' }>
  | { type: 'readMessages'; ids: string[] }
  | { type: 'push'; token: string | null };

export interface AccountNestRequest {
  requestId: string;
  command: AccountNestCommand;
  epoch: number;
  members?: string[];
  grantId?: string;
  grantVersion?: number;
}
export interface AccountNestResult {
  nestId?: string;
  token?: string;
  preview?: NestInvite;
}
