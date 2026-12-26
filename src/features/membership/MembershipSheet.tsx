import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { openAppearance } from '@/features/appearance/entry';
import { translate, useT } from '@/i18n';
import { isDevToolsEnabled } from '@/platform/appVariant';
import { isBusy, needsConfirmation, type Checkout, type StoreResult } from '@/services/membership/checkout';
import { createPreview } from '@/services/membership/preview';
import { overlay } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { KeyboardScrollView } from '@/ui/components/KeyboardForm';
import { ListRow } from '@/ui/components/ListRow';
import { StickerCard } from '@/ui/components/StickerCard';
import { WindowScene } from '@/ui/windowJournal/WindowScene';
import { space } from '@/ui/tokens';

import type { Entry } from './entry';
const copy = (key: string) => translate('membership.' + key, { ns: 'settings' });

function Purchase({
  checkout,
  preview,
  onVerified,
  manageOnly,
}: {
  checkout: Checkout;
  preview?: NonNullable<ReturnType<typeof createPreview>>;
  onVerified: () => void;
  manageOnly: boolean;
}) {
  const { t } = useT('settings');
  const state = useSyncExternalStore(checkout.subscribe, checkout.getState);
  const { phase, offers, selected } = state;
  const [outcome, setOutcome] = useState<StoreResult>('completed');
  useEffect(() => {
    if (!manageOnly && checkout.getState().phase === 'idle') void checkout.load();
  }, [checkout, manageOnly]);
  const restore = (
    <CandyButton
      label={copy(preview ? 'demoRestore' : 'restore')}
      variant="secondary"
      disabled={isBusy(phase) || needsConfirmation(phase)}
      loading={phase === 'restoring'}
      onPress={() => void checkout.submit('restore')}
    />
  );
  const locked = isBusy(phase) || needsConfirmation(phase);
  if (phase === 'verified')
    return (
      <>
        <AppText variant="title3" tone="success">
          {copy(preview ? 'demoSuccess' : 'verified')}
        </AppText>
        <CandyButton label={copy('back')} onPress={onVerified} />
      </>
    );
  if (manageOnly)
    return (
      <>
        {phase !== 'idle' && phase !== 'ready' ? (
          <AppText variant="callout" tone="secondary">
            {copy(phase)}
          </AppText>
        ) : null}
        {needsConfirmation(phase) ? (
          <CandyButton label={copy('check')} onPress={() => void checkout.submit('reconcile')} />
        ) : (
          restore
        )}
      </>
    );
  return (
    <>
      {preview ? (
        <AppText variant="callout" tone="warning">
          {copy('demoNotice')}
        </AppText>
      ) : null}
      {offers.map((offer) => (
        <CandyButton
          key={offer.id}
          variant={selected?.id === offer.id ? 'primary' : 'secondary'}
          label={(selected?.id === offer.id ? '✓  ' : '') + offer.cycle + '  ·  ' + offer.price}
          disabled={locked}
          onPress={() => checkout.select(offer.id)}
        />
      ))}
      {phase !== 'ready' && phase !== 'idle' ? (
        <AppText variant="callout" tone="secondary" accessibilityLiveRegion="polite">
          {copy(phase)}
        </AppText>
      ) : null}
      {!offers.length && !locked ? <CandyButton label={copy('retry')} onPress={() => void checkout.load()} /> : null}
      {preview && !locked ? (
        <ListRow
          label={copy('scenario')}
          value={copy(outcome)}
          onPress={() => {
            const choices: StoreResult[] = ['completed', 'cancelled', 'pending', 'failed'];
            const next = choices[(choices.indexOf(outcome) + 1) % choices.length];
            preview.setOutcome(next);
            setOutcome(next);
          }}
        />
      ) : null}
      {needsConfirmation(phase) ? (
        <CandyButton label={copy('check')} onPress={() => void checkout.submit('reconcile')} />
      ) : offers.length ? (
        <CandyButton
          label={
            selected
              ? t(preview ? 'membership.simulate' : 'membership.subscribe', {
                  price: selected.price,
                  cycle: selected.cycle,
                })
              : copy('select')
          }
          disabled={!selected || locked}
          loading={phase === 'purchasing'}
          onPress={() => void checkout.submit('purchase')}
        />
      ) : null}
      <AppText variant="caption" tone="secondary">
        {copy('renewal')}
      </AppText>
      {restore}
    </>
  );
}

export function MembershipSheet({ entry, close }: { entry: Entry; close: () => void }) {
  const { t } = useT('settings');
  const [preview, setPreview] = useState<ReturnType<typeof createPreview>>(null);
  const [checking, setChecking] = useState(false);
  const [active, setActive] = useState(entry.nestPro);
  const [error, setError] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const store = entry.checkout;
  const checkout = preview?.checkout ?? store;
  const refresh = async () => {
    if (!entry.refreshNest || checking) return;
    setChecking(true);
    setError(false);
    try {
      const granted = await entry.refreshNest();
      if (!mounted.current) return;
      setActive(granted);
      if (granted && entry.origin !== 'me') {
        close();
        entry.onVerified?.();
      }
    } catch {
      setError(true);
    } finally {
      setChecking(false);
    }
  };
  return (
    <>
      <CandyButton variant="text" size="sm" label={copy('close')} onPress={close} />
      <KeyboardScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ gap: space.md, paddingBottom: space.md }}>
        <AppText variant="title1" accessibilityRole="header" align="center">
          {t('membership.title')}
        </AppText>
        {!preview ? <WindowScene kind="nest" maxHeight={144} interactive={false} /> : null}
        <AppText variant="title2" align="center">
          {copy(entry.origin)}
        </AppText>
        <AppText variant="callout" tone="secondary" align="center">
          {copy(entry.origin === 'appearance' ? 'appearanceHint' : 'benefit')}
        </AppText>
        {!preview ? (
          <StickerCard style={{ gap: space.sm }}>
            <AppText variant="title3">{copy(active === undefined ? 'intro' : active ? 'enabled' : 'free')}</AppText>
            <AppText variant="callout" tone="secondary">
              {copy('personal')}
            </AppText>
            {entry.refreshNest ? (
              <CandyButton
                variant="secondary"
                size="sm"
                label={copy('refresh')}
                loading={checking}
                onPress={() => void refresh()}
              />
            ) : null}
            {error ? (
              <AppText variant="caption" tone="danger">
                {copy('refreshError')}
              </AppText>
            ) : null}
          </StickerCard>
        ) : null}
        {!preview && entry.origin === 'me' ? (
          <ListRow label={copy('appearance')} detail={copy('appearanceHint')} onPress={openAppearance} />
        ) : null}
        {checkout ? (
          <Purchase
            checkout={checkout}
            manageOnly={!!active && !preview}
            preview={preview ?? undefined}
            onVerified={() => {
              if (preview) {
                setPreview(null);
                return;
              }
              if (entry.refreshNest) void refresh();
              else {
                close();
                entry.onVerified?.();
              }
            }}
          />
        ) : null}
        {!checkout ? (
          <AppText variant="callout" tone="secondary">
            {copy('notLive')}
          </AppText>
        ) : null}
        {!checkout && __DEV__ && isDevToolsEnabled ? (
          <CandyButton
            variant="secondary"
            label={copy('demo')}
            onPress={() => setPreview(createPreview(['monthly', 'quarterly', 'yearly'].map(copy)))}
          />
        ) : null}
        <AppText variant="caption" tone="secondary">
          {copy('restoreHint')}
        </AppText>
        {store && !preview
          ? (['manage', 'terms', 'privacy'] as const).map((page) => (
              <ListRow
                key={page}
                label={copy(page)}
                showDivider
                onPress={() => void store?.open(page).catch(() => overlay.toast(copy('linkError')))}
              />
            ))
          : null}
        {!active && !preview ? <CandyButton label={copy('continue')} variant="text" onPress={close} /> : null}
      </KeyboardScrollView>
    </>
  );
}
