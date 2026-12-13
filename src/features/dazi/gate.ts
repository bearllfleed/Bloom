/**
 * 搭子封闭验证总开关与开发版信任文案。
 * 仅在开发环境且开发工具开启时暴露入口与路由。
 */
import { isDevToolsEnabled } from '@/platform/appVariant';

export function isDaziEnabled(): boolean {
  return __DEV__ && isDevToolsEnabled;
}

export const daziTrustCopy = {
  localWithDazi: '个人历史、备注、心情与健康数据仅留本机。开启搭子后，只按你确认的可见范围同步当前进度汇总。',
} as const;
