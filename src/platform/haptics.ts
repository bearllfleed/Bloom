/**
 * 触感反馈（docs/window-journal/feedback.md）：
 * 全 App 统一从这里调用，受偏好"触感反馈"开关与前台状态控制，并做 100ms 全局最小间隔保护。
 * 首版仅使用平台预设（selection / light / soft / success / warning），不做重击、长震或自编序列。
 */
import { AppState } from 'react-native';

import { usePrefs } from '@/stores/prefsStore';

import { monotonicNow } from './monotonicNow';

export type HapticKind = 'selection' | 'light' | 'soft' | 'success' | 'warning';

const GLOBAL_MIN_GAP_MS = 100;
const ERROR_COOLDOWN_MS = 2000;
let lastHapticAt = -GLOBAL_MIN_GAP_MS;
const errorCooldowns = new Map<string, number>();

function canFire(bypassGap: boolean): boolean {
  if (!usePrefs.getState().haptics) return false;
  if (AppState?.currentState && AppState.currentState !== 'active') return false;
  const now = monotonicNow();
  if (!bypassGap && now - lastHapticAt < GLOBAL_MIN_GAP_MS) return false;
  lastHapticAt = now;
  return true;
}

function loadExpoHaptics(): typeof import('expo-haptics') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo-haptics') as typeof import('expo-haptics');
}

function run(task: (mod: typeof import('expo-haptics')) => Promise<void>, bypassGap = false): boolean {
  if (!canFire(bypassGap)) return false;
  try {
    const mod = loadExpoHaptics();
    void Promise.resolve(task(mod)).catch(() => {
      // 部分机型或测试环境不支持触感模块，忽略即可
    });
  } catch {
    // 测试环境或不支持触感模块的平台忽略即可
  }
  return true;
}

export function resetHapticsThrottle(): void {
  lastHapticAt = -GLOBAL_MIN_GAP_MS;
  errorCooldowns.clear();
}

export const haptics = {
  /** 跨过明确刻度、切换新选项（最轻） */
  selection: (bypassGap = false) => run((H) => H.selectionAsync(), bypassGap),
  /** 成功记一笔、确认送出、启动计时、长按菜单成立 */
  light: (bypassGap = false) => run((H) => H.impactAsync(H.ImpactFeedbackStyle.Light), bypassGap),
  /** 撤销、暂停、抚摸宠物、删除确认（轻柔回落） */
  soft: (bypassGap = false) => run((H) => H.impactAsync(H.ImpactFeedbackStyle.Soft), bypassGap),
  /** 当天全勤、专注成功结束、手动毕业 */
  success: (bypassGap = false) => run((H) => H.notificationAsync(H.NotificationFeedbackType.Success), bypassGap),
  /** 主动提交被拒、写入失败或邀请失效（提醒修正） */
  warning: (bypassGap = false) => run((H) => H.notificationAsync(H.NotificationFeedbackType.Warning), bypassGap),
  /** 同一错误 2 秒内不重复提醒 */
  error: (errorKey: string) => {
    const now = monotonicNow();
    const prev = errorCooldowns.get(errorKey) ?? -ERROR_COOLDOWN_MS;
    if (now - prev < ERROR_COOLDOWN_MS) return false;
    errorCooldowns.set(errorKey, now);
    return run((H) => H.notificationAsync(H.NotificationFeedbackType.Warning), true);
  },
  /** 向后兼容旧引用：统一收口为轻触，不使用重击 */
  heavy: (bypassGap = false) => run((H) => H.impactAsync(H.ImpactFeedbackStyle.Light), bypassGap),
};
