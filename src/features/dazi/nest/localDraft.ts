/**
 * 本机草拟状态与已读消息记录（仅当前内存会话，绝不伪造已联网或服务器数据）。
 */
import { useSyncExternalStore } from 'react';

import { aliases } from '@/domain/dazi/contract';
import type { Alias, Pet } from '@/domain/dazi/nest';

export interface LocalNestDraft {
  name: string;
  pet: Pet;
  petName: string;
  alias: Alias;
  customized: boolean;
}

const DEFAULT_DRAFT: LocalNestDraft = {
  name: '我的小窝草稿',
  pet: 'cat',
  petName: '饭团',
  alias: aliases[0],
  customized: false,
};

let draftState: LocalNestDraft = { ...DEFAULT_DRAFT };
const draftListeners = new Set<() => void>();

export function getLocalNestDraft(): LocalNestDraft {
  return draftState;
}

export function setLocalNestDraft(next: Partial<LocalNestDraft>): void {
  draftState = { ...draftState, ...next, customized: true };
  draftListeners.forEach((listener) => listener());
}

export function resetLocalNestDraft(): void {
  draftState = { ...DEFAULT_DRAFT };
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
