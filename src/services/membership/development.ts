import type { MembershipSnapshot, MembershipStatus } from '@/domain/membership/entitlement';
import { isDevToolsEnabled } from '@/platform/appVariant';
import type { MembershipSource } from './membershipService';

/** 仅供本地开发预览，不保存、不发送至服务端。 */
export function createDevelopmentSource(readStatus: () => MembershipStatus, now: () => number): MembershipSource {
  let version = 0;
  return async (subject): Promise<MembershipSnapshot | null> => {
    if (!__DEV__ || !isDevToolsEnabled) return null;
    const status = readStatus();
    if (status === 'unknown') return null;
    const verifiedAt = now();
    const base = { subject, version: ++version, verifiedAt, cacheUntil: verifiedAt + 3600000 };
    return status === 'active' || status === 'cancelled'
      ? { ...base, status: 'subscribed', period: 'monthly', expiresAt: base.cacheUntil, autoRenew: status === 'active' }
      : { ...base, status };
  };
}
