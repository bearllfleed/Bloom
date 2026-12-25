/**
 * 更新说明（由 settings 语言包动态提供三语内容）。
 */
import { translateArray } from '@/i18n/core';

export interface ChangelogEntry {
  version: string;
  date: string;
  readonly items: string[];
}

export const changelog: readonly ChangelogEntry[] = [
  {
    version: '0.2.0',
    date: '2026-11-22',
    get items() {
      return translateArray('changelog.v0_2_0', { ns: 'settings' });
    },
  },
  {
    version: '0.1.0',
    date: '2026-11-22',
    get items() {
      return translateArray('changelog.v0_1_0', { ns: 'settings' });
    },
  },
];
