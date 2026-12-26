import { billingPeriods, type BillingPeriod } from '@/domain/membership/entitlement';
import type { createMembershipService } from './membershipService';

export type Offer = Readonly<{ id: string; period: BillingPeriod; price: string; cycle: string }>;
export type StoreResult = 'completed' | 'cancelled' | 'pending' | 'notFound' | 'failed';
export interface SubscriptionStore {
  products(): Promise<readonly Offer[]>;
  purchase(id: string): Promise<StoreResult>;
  restore(): Promise<StoreResult>;
  reconcile(): Promise<StoreResult>;
  open(page: 'terms' | 'privacy' | 'manage'): Promise<void>;
}
type Phase =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'unavailable'
  | 'purchasing'
  | 'restoring'
  | 'checking'
  | 'verified'
  | 'unverified'
  | Exclude<StoreResult, 'completed'>;
type State = Readonly<{ phase: Phase; offers: readonly Offer[]; selected?: Offer }>;

export function isBusy(phase: Phase) {
  return ['loading', 'purchasing', 'restoring', 'checking'].includes(phase);
}
export function needsConfirmation(phase: Phase) {
  return phase === 'pending' || phase === 'unverified';
}

/** 每个订阅主体复用一个实例。离开购买界面不会清除交易锁。 */
export function createCheckout(
  store: SubscriptionStore,
  membership: Pick<ReturnType<typeof createMembershipService>, 'refresh' | 'status'>,
) {
  let state: State = { phase: 'idle', offers: [] };
  const listeners = new Set<() => void>();
  function update(patch: Partial<State>) {
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  }
  function active() {
    const status = membership.status();
    return status === 'active' || status === 'cancelled';
  }
  async function load() {
    if (isBusy(state.phase) || needsConfirmation(state.phase)) return;
    update({ phase: 'loading', offers: [], selected: undefined });
    try {
      const offers = await store.products();
      const valid =
        offers.length === billingPeriods.length &&
        new Set(offers.map((o) => o.id)).size === billingPeriods.length &&
        billingPeriods.every((period) =>
          offers.some((o) => o.period === period && o.id.trim() && o.price.trim() && o.cycle.trim()),
        );
      if (valid) {
        update({ phase: 'ready', offers: billingPeriods.map((p) => ({ ...offers.find((o) => o.period === p)! })) });
        return;
      }
    } catch {
      /* 不用静态价格兜底 */
    }
    update({ phase: 'unavailable' });
  }
  async function submit(action: 'purchase' | 'restore' | 'reconcile') {
    if (isBusy(state.phase) || state.phase === 'verified') return;
    if (needsConfirmation(state.phase) !== (action === 'reconcile')) return;
    const selected = state.selected;
    if (action === 'purchase') {
      if (!selected) return;
      if (active()) {
        update({ phase: 'verified' });
        return;
      }
      if (membership.status() === 'unknown') {
        update({ phase: 'unverified' });
        return;
      }
    }
    update({ phase: action === 'purchase' ? 'purchasing' : action === 'restore' ? 'restoring' : 'checking' });
    try {
      const result = action === 'purchase' ? await store.purchase(selected!.id) : await store[action]();
      if (result !== 'completed') {
        // 已发起的交易只有商店明确取消或失败，才能重新购买。
        update({ phase: result === 'notFound' && action !== 'restore' ? 'unverified' : result });
        return;
      }
      update({ phase: 'checking' });
      const accepted = await membership.refresh();
      update({ phase: accepted && active() ? 'verified' : 'unverified' });
    } catch {
      update({ phase: action === 'restore' ? 'failed' : 'unverified' });
    }
  }
  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    load,
    submit,
    select(id: string) {
      if (isBusy(state.phase) || needsConfirmation(state.phase) || state.phase === 'verified') return;
      update({ selected: state.offers.find((o) => o.id === id), phase: 'ready' });
    },
    open: (page: Parameters<SubscriptionStore['open']>[0]) => store.open(page),
  };
}
export type Checkout = ReturnType<typeof createCheckout>;
