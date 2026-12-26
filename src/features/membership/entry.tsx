import { lazy, Suspense } from 'react';
import { useT } from '@/i18n';
import { overlay } from '@/stores/overlayQueue';
import { CandyButton } from '@/ui/components/CandyButton';
import type { Checkout } from '@/services/membership/checkout';
import type { NestClient } from '@/domain/dazi/nest';

const Sheet = lazy(() => import('./MembershipSheet').then((m) => ({ default: m.MembershipSheet })));

export type Entry = {
  origin: 'me' | 'nest' | 'invite' | 'share' | 'appearance';
  nestPro?: boolean;
  refreshNest?: () => Promise<boolean>;
  onVerified?: () => void;
  checkout?: Checkout;
};

export function nestEntry(origin: 'nest' | 'invite' | 'share', client: NestClient, onVerified?: () => void): Entry {
  return {
    origin,
    nestPro: false,
    refreshNest: async () => {
      await client.refresh();
      const state = client.getState();
      return state.accountMode === true && state.connected && state.pro;
    },
    onVerified,
  };
}
export function openMembership(entry: Entry) {
  overlay.openSheet((close) => (
    <Suspense fallback={null}>
      <Sheet entry={entry} close={close} />
    </Suspense>
  ));
}

export function ProButton({ entry }: { entry: Entry }) {
  const { t } = useT('settings');
  return <CandyButton label={t('membership.learn')} onPress={() => openMembership(entry)} />;
}
