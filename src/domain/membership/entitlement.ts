/** 仅新增付费操作需要查询。个人项目、基础回顾、旧作品导出和隐私出口始终独立。 */
export const proCapabilities = [
  'dazi.access',
  'yearbook.generate',
  'yearbook.customize',
  'appearance.themes',
  'appearance.icons',
  'appearance.animations',
] as const;
export type ProCapability = (typeof proCapabilities)[number];
export const billingPeriods = ['monthly', 'quarterly', 'yearly'] as const;
export type BillingPeriod = (typeof billingPeriods)[number];

// 服务端按订阅主体递增版本。cacheUntil 是本次核验可复用的截止时间，所有时间均为毫秒。
type SnapshotBase = Readonly<{ subject: string; version: number; verifiedAt: number; cacheUntil: number }>;
export type MembershipSnapshot = SnapshotBase &
  (
    | { readonly status: 'free' | 'refunded' | 'revoked' | 'expired' }
    | {
        readonly status: 'subscribed';
        readonly period: BillingPeriod;
        readonly expiresAt: number;
        readonly autoRenew: boolean;
      }
  );

export type MembershipStatus = 'unknown' | 'active' | 'cancelled' | 'expired' | 'free' | 'refunded' | 'revoked';

export function isSnapshot(value: unknown, subject: string): value is MembershipSnapshot {
  if (!value || typeof value !== 'object' || !subject.trim()) return false;
  const s = value as Record<string, unknown>;
  const validNumber = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
  if (
    s.subject !== subject ||
    !validNumber(s.version) ||
    !validNumber(s.verifiedAt) ||
    !validNumber(s.cacheUntil) ||
    s.cacheUntil <= s.verifiedAt
  )
    return false;
  if (s.status === 'subscribed') {
    return (
      billingPeriods.some((p) => p === s.period) &&
      typeof s.autoRenew === 'boolean' &&
      validNumber(s.expiresAt) &&
      s.expiresAt > s.verifiedAt
    );
  }
  return s.status === 'free' || s.status === 'expired' || s.status === 'refunded' || s.status === 'revoked';
}

export function membershipStatus(snapshot: MembershipSnapshot | null, now: number): MembershipStatus {
  if (!snapshot || !Number.isSafeInteger(now) || now < snapshot.verifiedAt) return 'unknown';
  // 自动续期可能已成功但尚未刷新，不能凭上期截止时间引导再次付款。
  if (snapshot.status === 'subscribed' && now >= snapshot.expiresAt) return snapshot.autoRenew ? 'unknown' : 'expired';
  if (now >= snapshot.cacheUntil) return 'unknown';
  if (snapshot.status !== 'subscribed') return snapshot.status;
  return snapshot.autoRenew ? 'active' : 'cancelled';
}

/** 搭子始终要求在线服务端复核。客户端不能授予业务访问权。 */
export function decideAccess(status: MembershipStatus, capability: ProCapability) {
  if (status === 'unknown') return 'refresh';
  if (status !== 'active' && status !== 'cancelled') return 'requiresPro';
  if (capability === 'dazi.access') return 'verifyOnline';
  return proCapabilities.includes(capability) ? 'allowed' : 'unsupported';
}
