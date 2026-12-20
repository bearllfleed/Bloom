/**
 * 搭子总开关与信任文案。
 * 开发版默认开启，预览版和正式版需要在构建时显式设置 EXPO_PUBLIC_DAZI_ENABLED=1。
 */
import { isDevToolsEnabled } from '@/platform/appVariant';

export function isDaziEnabled(): boolean {
  return (__DEV__ && isDevToolsEnabled) || process.env.EXPO_PUBLIC_DAZI_ENABLED === '1';
}

export const daziTrustCopy = {
  localWithDazi: '个人历史、备注、心情与健康数据仅留本机。开启搭子后，只按你确认的可见范围同步当前进度汇总。',
} as const;
