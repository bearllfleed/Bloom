import { getCurrentLocale } from '@/i18n/core';
import { nestPushToken, onNestTokenChange, supportsNestPush } from '@/platform/nestPush';
import { events } from '@/services/events';
import { newId } from '@/utils/id';

import { accountClient } from './accountClient';
import { resolveAccountConfig } from './accountConfig';
import { daziErrorText } from './errorText';

export { supportsNestPush };

function currentTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Shanghai';
  } catch {
    return 'Asia/Shanghai';
  }
}

let generation = 0;
export async function setNestPush(
  enable: boolean,
  automatic = false,
  nativeToken?: Parameters<typeof nestPushToken>[1],
) {
  const { identity, overview } = accountClient.getState();
  if (!identity || !overview || (enable && !overview.pushAvailable)) {
    throw Error(daziErrorText('PUSH_NOT_ENABLED'));
  }
  if (automatic && !overview.pushEnabled) return;
  const seq = ++generation;
  const guard = () => {
    if (seq !== generation || accountClient.getState().identity?.deviceId !== identity.deviceId) {
      throw Error(daziErrorText('PUSH_STATE_CHANGED'));
    }
  };
  const token = enable ? await nestPushToken(!automatic, nativeToken) : null;
  guard();
  const command =
    token === null
      ? { type: 'push' as const, token: null }
      : { type: 'push' as const, token, locale: getCurrentLocale(), timeZone: currentTimeZone() };
  await accountClient.nest({ requestId: newId(), epoch: overview.epoch!, command }, guard);
  guard();
  await accountClient.refreshOverview();
}

export function startNestNotifications() {
  if (!resolveAccountConfig().configured) return;
  void accountClient.restore().catch(() => {});
  if (!supportsNestPush) return;
  let active: string | undefined;
  let stop: (() => void) | undefined;
  const refresh = (nativeToken?: Parameters<typeof nestPushToken>[1]) =>
    void setNestPush(true, true, nativeToken).catch(() => {});
  function sync() {
    const { identity, overview } = accountClient.getState();
    const device = overview?.pushEnabled && overview.pushAvailable ? identity?.deviceId : undefined;
    if (device === active) return;
    stop?.();
    stop = undefined;
    active = device;
    if (device) {
      stop = onNestTokenChange(refresh);
      refresh();
    }
  }
  sync();
  const unsub = accountClient.subscribe(sync);
  const unsubLocale = events.subscribe((event) => {
    if (event.type === 'localeChanged' && active) {
      refresh();
    }
  });
  return () => {
    unsub();
    unsubLocale();
    stop?.();
  };
}
