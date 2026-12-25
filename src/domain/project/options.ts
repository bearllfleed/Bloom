import { translate } from '../../i18n/core';
import type { AppLocale } from '../../i18n/locale';

export type ProjectSlot = 'any' | 'morning' | 'afternoon' | 'evening';

export interface ProjectOptions {
  slot?: ProjectSlot;
  reminderText?: string;
  repeatMinutes?: 10 | 20 | 30;
  reminderSound?: 'default' | 'soft';
  presets?: number[];
}

export function projectSlotLabel(slot: ProjectSlot, locale?: AppLocale): string {
  return translate(`slots.${slot}`, { ns: 'project', lng: locale });
}

export const projectSlots: readonly { readonly value: ProjectSlot; readonly label: string }[] = (
  ['any', 'morning', 'afternoon', 'evening'] as const
).map((value) => ({
  value,
  get label() {
    return projectSlotLabel(value);
  },
}));

export function matchesSlot(slot: ProjectSlot | undefined, filter: ProjectSlot) {
  return filter === 'any' || !slot || slot === 'any' || slot === filter;
}
