import { billingPeriods } from '@/domain/membership/entitlement';
import { isDevToolsEnabled } from '@/platform/appVariant';
import { createCheckout, type StoreResult } from './checkout';
import { createMembershipService } from './membershipService';

/** 独立演示，不读写真实账号、订单或全局会员状态。 */
export function createPreview(cycles: readonly string[]) {
  if (!__DEV__ || !isDevToolsEnabled) return null;
  let purchased = false;
  let outcome: StoreResult = 'completed';
  let period = billingPeriods[0] as (typeof billingPeriods)[number];
  let version = 0;
  const membership = createMembershipService(
    async (subject) => {
      const base = { subject, verifiedAt: 1, cacheUntil: 100, version: ++version };
      return purchased
        ? { ...base, status: 'subscribed', period, expiresAt: 100, autoRenew: true }
        : { ...base, status: 'free' };
    },
    () => 2,
  );
  membership.reset('demo');
  const checkout = createCheckout(
    {
      async products() {
        await membership.refresh();
        return billingPeriods.map((p, i) => ({ id: p, period: p, price: ['¥6', '¥15', '¥36'][i], cycle: cycles[i] }));
      },
      async purchase(id) {
        period = billingPeriods.find((p) => p === id)!;
        purchased = outcome === 'completed';
        return outcome;
      },
      async reconcile() {
        purchased = true;
        return 'completed';
      },
      async restore() {
        purchased = true;
        return 'completed';
      },
      async open() {
        throw Error('preview');
      },
    },
    membership,
  );
  return {
    checkout,
    setOutcome(value: StoreResult) {
      outcome = value;
    },
  };
}
