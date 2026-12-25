/**
 * 搭子总开关与信任文案。
 * 开发版默认开启，预览版和正式版需要在构建时显式设置 EXPO_PUBLIC_DAZI_ENABLED=1。
 */
import { translate } from '@/i18n/core';
import { isDevToolsEnabled } from '@/platform/appVariant';

export function isDaziEnabled(): boolean {
  return (__DEV__ && isDevToolsEnabled) || process.env.EXPO_PUBLIC_DAZI_ENABLED === '1';
}

export const daziTrustCopy = {
  get localWithDazi() {
    return translate('trust.localWithDazi', { ns: 'dazi' });
  },
} as const;
