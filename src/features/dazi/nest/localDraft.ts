/**
 * 本机草拟状态与已读消息记录（仅当前内存会话，绝不伪造已联网或服务器数据）。
 */
import { useSyncExternalStore } from 'react';

import { aliases } from '@/domain/dazi/contract';
import type { Alias, Pet } from '@/domain/dazi/nest';
import { getCurrentLocale, subscribeLocale, translate } from '@/i18n/core';

export interface LocalNestDraft {
  name: string;
  pet: Pet;
  petName: string;
  alias: Alias;
  customized: boolean;
}

function makeDefaultDraft(): LocalNestDraft {
  return {
    name: translate('nest.draft.defaultName', { ns: 'dazi' }),
    pet: 'cat',
    petName: translate('nest.species.cat.defaultName', { ns: 'dazi' }),
    alias: aliases[0],
    customized: false,
  };
}

let defaultLocale = getCurrentLocale();
let defaultSnapshot: LocalNestDraft = makeDefaultDraft();
let customDraftState: LocalNestDraft | null = null;
const draftListeners = new Set<() => void>();

subscribeLocale((next) => {
  defaultLocale = next;
  defaultSnapshot = makeDefaultDraft();
  if (!customDraftState) {
    draftListeners.forEach((listener) => listener());
  }
});

export function getLocalNestDraft(): LocalNestDraft {
  if (customDraftState) return customDraftState;
  const nowLocale = getCurrentLocale();
  if (nowLocale !== defaultLocale) {
    defaultLocale = nowLocale;
    defaultSnapshot = makeDefaultDraft();
  }
  return defaultSnapshot;
}

export function setLocalNestDraft(next: Partial<LocalNestDraft>): void {
  customDraftState = { ...getLocalNestDraft(), ...next, customized: true };
  draftListeners.forEach((listener) => listener());
}

export function resetLocalNestDraft(): void {
  customDraftState = null;
  defaultLocale = getCurrentLocale();
  defaultSnapshot = makeDefaultDraft();
  draftListeners.forEach((listener) => listener());
}

export function useLocalNestDraft(): LocalNestDraft {
  return useSyncExternalStore(
    (listener) => {
      draftListeners.add(listener);
      return () => draftListeners.delete(listener);
    },
    getLocalNestDraft,
    getLocalNestDraft,
  );
}

const seenMessageIds = new Set<string>();
const seenListeners = new Set<() => void>();

export function markMessagesSeen(ids: readonly string[]): void {
  let changed = false;
  for (const id of ids) {
    if (!seenMessageIds.has(id)) {
      seenMessageIds.add(id);
      changed = true;
    }
  }
  if (changed) {
    seenListeners.forEach((listener) => listener());
  }
}

export function isMessageSeen(id: string): boolean {
  return seenMessageIds.has(id);
}

export function resetSeenMessages(): void {
  seenMessageIds.clear();
  seenListeners.forEach((listener) => listener());
}

export function useSeenMessageCheck(): (id: string) => boolean {
  useSyncExternalStore(
    (listener) => {
      seenListeners.add(listener);
      return () => seenListeners.delete(listener);
    },
    () => seenMessageIds.size,
    () => seenMessageIds.size,
  );
  return isMessageSeen;
}
