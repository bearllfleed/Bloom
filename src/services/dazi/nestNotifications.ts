import { nestPushToken, onNestTokenChange, supportsNestPush } from '@/platform/nestPush';
import { newId } from '@/utils/id';
import { accountClient } from './accountClient';
import { resolveAccountConfig } from './accountConfig';

export { supportsNestPush };

let generation = 0;
export async function setNestPush(
  enable: boolean,
  automatic = false,
  nativeToken?: Parameters<typeof nestPushToken>[1],
) {
  const { identity, overview } = accountClient.getState();
  if (!identity || !overview || (enable && !overview.pushAvailable)) throw Error('当前账号暂未开通远程通知');
  if (automatic && !overview.pushEnabled) return;
  const seq = ++generation;
  const guard = () => {
    if (seq !== generation || accountClient.getState().identity?.deviceId !== identity.deviceId)
      throw Error('账号或通知设置已变化');
  };
  const token = enable ? await nestPushToken(!automatic, nativeToken) : null;
  guard();
  await accountClient.nest({ requestId: newId(), epoch: overview.epoch!, command: { type: 'push', token } }, guard);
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
  return () => {
    unsub();
    stop?.();
  };
}
