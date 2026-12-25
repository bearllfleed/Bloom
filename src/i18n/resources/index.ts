import enAchievement from './en/achievement.json';
import enCommon from './en/common.json';
import enDazi from './en/dazi.json';
import enErrors from './en/errors.json';
import enMood from './en/mood.json';
import enProject from './en/project.json';
import enSettings from './en/settings.json';
import enStats from './en/stats.json';
import enToday from './en/today.json';
import enWidget from './en/widget.json';

import zhHansAchievement from './zh-Hans/achievement.json';
import zhHansCommon from './zh-Hans/common.json';
import zhHansDazi from './zh-Hans/dazi.json';
import zhHansErrors from './zh-Hans/errors.json';
import zhHansMood from './zh-Hans/mood.json';
import zhHansProject from './zh-Hans/project.json';
import zhHansSettings from './zh-Hans/settings.json';
import zhHansStats from './zh-Hans/stats.json';
import zhHansToday from './zh-Hans/today.json';
import zhHansWidget from './zh-Hans/widget.json';

import zhHantAchievement from './zh-Hant/achievement.json';
import zhHantCommon from './zh-Hant/common.json';
import zhHantDazi from './zh-Hant/dazi.json';
import zhHantErrors from './zh-Hant/errors.json';
import zhHantMood from './zh-Hant/mood.json';
import zhHantProject from './zh-Hant/project.json';
import zhHantSettings from './zh-Hant/settings.json';
import zhHantStats from './zh-Hant/stats.json';
import zhHantToday from './zh-Hant/today.json';
import zhHantWidget from './zh-Hant/widget.json';

export const DEFAULT_NS = 'common' as const;

export const I18N_NAMESPACES = [
  'common',
  'today',
  'project',
  'stats',
  'mood',
  'achievement',
  'settings',
  'dazi',
  'widget',
  'errors',
] as const;

export type I18nNamespace = (typeof I18N_NAMESPACES)[number];

export const resources = {
  'zh-Hans': {
    common: zhHansCommon,
    today: zhHansToday,
    project: zhHansProject,
    stats: zhHansStats,
    mood: zhHansMood,
    achievement: zhHansAchievement,
    settings: zhHansSettings,
    dazi: zhHansDazi,
    widget: zhHansWidget,
    errors: zhHansErrors,
  },
  'zh-Hant': {
    common: zhHantCommon,
    today: zhHantToday,
    project: zhHantProject,
    stats: zhHantStats,
    mood: zhHantMood,
    achievement: zhHantAchievement,
    settings: zhHantSettings,
    dazi: zhHantDazi,
    widget: zhHantWidget,
    errors: zhHantErrors,
  },
  en: {
    common: enCommon,
    today: enToday,
    project: enProject,
    stats: enStats,
    mood: enMood,
    achievement: enAchievement,
    settings: enSettings,
    dazi: enDazi,
    widget: enWidget,
    errors: enErrors,
  },
} as const;
