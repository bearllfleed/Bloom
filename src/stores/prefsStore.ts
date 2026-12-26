/**
 * 偏好设置（技术方案第 6 节末）：存在键值存储里，启动时同步读出。
 * 第 1 期用到昵称、头像、是否看过欢迎页、今日页月/周视图；其余字段在后续各期接入页面。
 */
import { create } from 'zustand';

import type { DayEndHour } from '@/domain/date';
import type { WeekStart } from '@/domain/types';
import { isLanguagePreference, syncLanguagePreference, type LanguagePreference } from '@/i18n';
import { clock } from '@/platform/clock';
import { kv } from '@/platform/kv';
import { events } from '@/services/events';
import type { ThemeColor } from '@/ui/tokens/themes';

export type Appearance = 'system' | 'light' | 'dark';
export type CalendarMode = 'month' | 'week';
export type CalendarHome = 'remember' | CalendarMode;
export type BackupEvery = 0 | 7 | 14 | 30;

export interface Prefs {
  nickname: string;
  /** 8 个朵朵头像之一 */
  avatarId: string;
  /** 首次启动的欢迎页是否已完成 */
  onboarded: boolean;
  /** 今日页日历上次选择的视图 */
  calendarMode: CalendarMode;
  appearance: Appearance;
  language: LanguagePreference;
  themeColor: ThemeColor;
  checkinEffect?: import('@/domain/membership/appearance').CheckinEffect;
  customTheme: string | null;
  weekStart: WeekStart;
  dayEndHour: DayEndHour;
  haptics: boolean;
  sound: boolean;
  /** 首页日历：记住上次，或固定月/周 */
  calendarHome: CalendarHome;
  /** 晚间汇总，默认关 */
  eveningSummary: boolean;
  eveningSummaryTime: string;
  /** 备份提醒间隔，0 为从不 */
  backupEveryDays: BackupEvery;
  /** 仅开发版：在组件陈列页模拟系统"减弱动态效果" */
  devReduceMotion: boolean;
}

const DEFAULTS: Prefs = {
  nickname: '',
  avatarId: 'plain',
  onboarded: false,
  calendarMode: 'week',
  appearance: 'system',
  language: 'system',
  themeColor: 'sage',
  checkinEffect: 'classic',
  customTheme: null,
  weekStart: 1,
  dayEndHour: 0,
  haptics: true,
  sound: false,
  calendarHome: 'remember',
  eveningSummary: false,
  eveningSummaryTime: '21:30',
  backupEveryDays: 30,
  devReduceMotion: false,
};

const STORAGE_KEY = 'prefs';

function load(): Prefs {
  const saved = kv.getJSON<Partial<Prefs>>(STORAGE_KEY) ?? {};
  return {
    ...DEFAULTS,
    ...saved,
    language: isLanguagePreference(saved.language) ? saved.language : DEFAULTS.language,
  };
}

interface PrefsState extends Prefs {
  update: (patch: Partial<Prefs>) => void;
}

export const usePrefs = create<PrefsState>((set, get) => ({
  ...load(),
  update: (patch) => {
    const { update: _update, ...current } = get();
    const next: Prefs = { ...current, ...patch };
    kv.setJSON(STORAGE_KEY, next);
    set(patch);
    if (patch.dayEndHour !== undefined) clock.setDayEndHour(patch.dayEndHour);
    if (patch.language !== undefined) {
      const { locale, changed } = syncLanguagePreference(next.language);
      if (changed) events.emit({ type: 'localeChanged', locale });
    }
  },
}));

/** 启动时把需要同步到其他模块的偏好推送出去 */
export function applyPrefsOnLaunch() {
  const state = usePrefs.getState();
  clock.setDayEndHour(state.dayEndHour);
  const { locale, changed } = syncLanguagePreference(state.language);
  if (changed) events.emit({ type: 'localeChanged', locale });
}
