/**
 * 日芽统一声触反馈调度器（docs/window-journal/feedback.md）：
 * - 先确定业务事实，再根据单次操作结果选择最多一组「触感 + 短音」；
 * - 处理优先级（灯息 > 满窗 > 开花 > 普通累加）、同周期首次跨线去重、连续操作节流与撤销打断；
 * - 组件层不得在 useEffect / 重挂载里直接调用触感或声音。
 */
import type { LocalDate } from '@/domain/types';

import { haptics, resetHapticsThrottle } from './haptics';
import { monotonicNow } from './monotonicNow';
import { playSound, releaseSounds, setSoundFocusRunning, stopSounds } from './sound';

const LIGHT_THROTTLE_MS = 160;
const DRAG_SLOT_THROTTLE_MS = 100;
const PET_COOLDOWN_MS = 2000;
const PET_TAP_COOLDOWN_MS = 220;
const PET_PURR_COOLDOWN_MS = 420;
const PET_TOY_COOLDOWN_MS = 240;
const ERROR_COOLDOWN_MS = 2000;

let lastLightAt = -LIGHT_THROTTLE_MS;
let lastDragSlotAt = -DRAG_SLOT_THROTTLE_MS;
let lastPetAt = -PET_COOLDOWN_MS;
let lastPetTapAt = -PET_TAP_COOLDOWN_MS;
let lastPetPurrAt = -PET_PURR_COOLDOWN_MS;
let lastPetToyAt = -PET_TOY_COOLDOWN_MS;
const errorCooldowns = new Map<string, number>();

/** 同项目同周期首次跨线标记（撤销后重达标走普通轻触，不重播开花） */
const crossedTargets = new Set<string>();
/** 已播过到点灯息的专注场次 ID */
const finishedFocusSessions = new Set<string>();
/** 已播过送花音的请求 ID */
const playedInteractionRequests = new Set<string>();
/** 已播过展画音的首次揭画批次 */
const revealedPrintBatches = new Set<string>();

export interface CheckInFeedbackInput {
  projectId: string;
  date: LocalDate;
  today: LocalDate;
  /** 周期键（如日期或周/月周期标识），用于同周期仅首次跨线开花 */
  periodKey?: string;
  /** 本次是否从未达标跨入达标 */
  completing: boolean;
  /** 当天是否首次成为全勤日 */
  perfect: 'none' | 'today' | 'past';
}

export type CheckInFeedbackOutcome = 'fullWindow' | 'bloom' | 'increment' | 'backfill';

export const feedback = {
  /** 底部导航切到不同页签（松手提交时仅一次） */
  tabSwitch(): void {
    haptics.selection?.();
  },

  /** 日历选日、周月切换、筛选、颜色、心情、步进器、底片条/图表落位 */
  select(): void {
    haptics.selection?.();
  },

  /** 长按菜单确实打开时给一次轻触 */
  longPressMenu(): void {
    haptics.light?.();
  },

  /** 排序模式抓取成立 */
  dragGrab(): void {
    haptics.light?.();
  },

  /** 排序模式跨入新槽位（100ms 独立限频） */
  dragSlot(): void {
    const now = monotonicNow();
    if (now - lastDragSlotAt < DRAG_SLOT_THROTTLE_MS) return;
    lastDragSlotAt = now;
    haptics.selection?.();
  },

  /**
   * 一次有效打卡写入后的统一声触判决：
   * 优先级：当天首次全勤（满窗 + success） > 首次跨过项目目标（开花 + light） > 普通累加/重达标/补录（light 无声）。
   */
  checkIn(input: CheckInFeedbackInput): CheckInFeedbackOutcome {
    const isBackfill = input.date < input.today;
    const cycleKey = `${input.projectId}|${input.periodKey ?? input.date}`;

    if (isBackfill) {
      const now = monotonicNow();
      if (now - lastLightAt >= LIGHT_THROTTLE_MS) {
        lastLightAt = now;
        haptics.light?.();
      }
      return 'backfill';
    }

    if (input.perfect === 'today') {
      if (input.completing) crossedTargets.add(cycleKey);
      lastLightAt = monotonicNow();
      haptics.success?.(true);
      void playSound('fullWindow');
      return 'fullWindow';
    }

    if (input.completing && !crossedTargets.has(cycleKey)) {
      crossedTargets.add(cycleKey);
      lastLightAt = monotonicNow();
      haptics.light?.(true);
      void playSound('bloom');
      return 'bloom';
    }

    const now = monotonicNow();
    if (now - lastLightAt >= LIGHT_THROTTLE_MS) {
      lastLightAt = now;
      haptics.light?.();
    }
    return 'increment';
  },

  /** 撤销单笔或整日：立即停旧音 + 柔触无声 */
  undo(): void {
    stopSounds?.();
    haptics.soft?.(true);
  },

  /** 新建项目、保存心情、补录、改量、恢复记录、小窝建窝/加入/分享/普通互动等主动提交成功 */
  mutateSuccess(): void {
    const now = monotonicNow();
    if (now - lastLightAt < LIGHT_THROTTLE_MS) return;
    lastLightAt = now;
    haptics.light?.();
  },

  /** 暂停/恢复项目、删除确认、放弃专注、暂停专注 */
  softState(): void {
    haptics.soft?.();
  },

  /** 手动确认毕业：完成触感 + 展画音 */
  graduateManual(): void {
    haptics.success?.(true);
    void playSound('openPrint');
  },

  /** 开始/继续专注 */
  focusStart(): void {
    haptics.light?.();
  },

  /** 专注加 5 分钟 */
  focusAddTime(): void {
    haptics.selection?.();
  },

  /** 专注前台自然到点并保存成功：最高优先级灯息 + 完成触感 */
  focusAutoFinish(sessionId: string): boolean {
    if (finishedFocusSessions.has(sessionId)) return false;
    finishedFocusSessions.add(sessionId);
    haptics.success?.(true);
    void playSound('lampOut', { bypassThrottle: true, bypassFocusMute: true });
    return true;
  },

  /** 专注提前结束手动保存 */
  focusEarlySave(): void {
    haptics.light?.(true);
  },

  /** 主动击掌确认后只轻拍一次。 */
  highFive(requestId: string): void {
    const key = 'highFive:' + requestId;
    if (playedInteractionRequests.has(key)) return;
    playedInteractionRequests.add(key);
    haptics.soft?.();
    void playSound('highFive');
  },
  /** 主动送花获确认，同一请求不重播。 */
  sendFlower(requestId?: string): void {
    if (requestId) {
      if (playedInteractionRequests.has(requestId)) return;
      playedInteractionRequests.add(requestId);
    }
    haptics.light?.(true);
    void playSound('sendFlower');
  },

  /** 摸猫 / 摸狗：柔触无声，2 秒内最多一次 */
  petAnimal(): boolean {
    const now = monotonicNow();
    if (now - lastPetAt < PET_COOLDOWN_MS) return false;
    lastPetAt = now;
    haptics.soft?.();
    return true;
  },

  /** 互动小窝分部位轻点宠物：头/肚柔触、击掌/连点彩蛋轻触，防高频连震 */
  petTap(zone: 'head' | 'paw' | 'belly' | 'combo'): boolean {
    const now = monotonicNow();
    if (zone !== 'combo' && now - lastPetTapAt < PET_TAP_COOLDOWN_MS) return false;
    lastPetTapAt = now;
    if (zone === 'paw' || zone === 'combo') {
      haptics.light?.();
    } else {
      haptics.soft?.();
    }
    return true;
  },

  /** 持续揉搓宠物的轻微呼噜/摇尾节律触感（420ms 限频，克制不吵） */
  petPurrTick(): boolean {
    const now = monotonicNow();
    if (now - lastPetPurrAt < PET_PURR_COOLDOWN_MS) return false;
    lastPetPurrAt = now;
    haptics.selection?.();
    return true;
  },

  /** 把宠物从软垫拎起时的轻提触感 */
  petLift(): void {
    haptics.light?.();
  },

  /** 宠物轻柔落回软垫时的回落触感 */
  petDrop(): void {
    haptics.soft?.();
  },

  /** 拨弄毛线球 / 网球或宠物扑接时的轻快触感 */
  petToyBounce(): boolean {
    const now = monotonicNow();
    if (now - lastPetToyAt < PET_TOY_COOLDOWN_MS) return false;
    lastPetToyAt = now;
    haptics.selection?.();
    return true;
  },

  /** 首次主动揭开新获得的纪念画：轻触 + 展画音（同批次仅一次） */
  revealNewPrint(batchKey: string): boolean {
    if (revealedPrintBatches.has(batchKey)) return false;
    revealedPrintBatches.add(batchKey);
    haptics.light?.(true);
    void playSound('openPrint');
    return true;
  },

  /** 主动提交被拒、写入失败或邀请失效：提醒触感，无警报声，同一问题 2 秒内不重复震 */
  error(errorKey: string): boolean {
    const now = monotonicNow();
    const prev = errorCooldowns.get(errorKey) ?? -ERROR_COOLDOWN_MS;
    if (now - prev < ERROR_COOLDOWN_MS) return false;
    errorCooldowns.set(errorKey, now);
    haptics.warning?.(true);
    return true;
  },

  /** 偏好页打开「触感反馈」开关时给一次轻触确认 */
  toggleHapticsOn(): void {
    haptics.light?.(true);
  },

  /** 偏好页打开「应用内音效」开关时试听一次达标开花音 */
  toggleSoundOn(): void {
    void playSound('bloom', { bypassThrottle: true, bypassFocusMute: true });
  },

  /** 偏好页关闭「应用内音效」时立即止音并释放 */
  toggleSoundOff(): void {
    releaseSounds?.();
  },

  /** 同步专注运行态，运行期间静默其他应用内短音 */
  setFocusRunning(running: boolean): void {
    setSoundFocusRunning?.(running);
  },

  /** 切后台或离开页面时取消未播音效 */
  cancelPending(): void {
    stopSounds?.();
  },

  /** 仅供测试清理内存状态 */
  _resetForTest(): void {
    lastLightAt = -LIGHT_THROTTLE_MS;
    lastDragSlotAt = -DRAG_SLOT_THROTTLE_MS;
    lastPetAt = -PET_COOLDOWN_MS;
    lastPetTapAt = -PET_TAP_COOLDOWN_MS;
    lastPetPurrAt = -PET_PURR_COOLDOWN_MS;
    lastPetToyAt = -PET_TOY_COOLDOWN_MS;
    errorCooldowns.clear();
    crossedTargets.clear();
    finishedFocusSessions.clear();
    playedInteractionRequests.clear();
    revealedPrintBatches.clear();
    resetHapticsThrottle?.();
    setSoundFocusRunning?.(false);
    releaseSounds?.();
  },
};
