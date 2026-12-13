/**
 * 订阅 nestClient 状态的 React Hook（useSyncExternalStore）与状态查找辅助。
 */
import { useSyncExternalStore } from 'react';

import type { Nest, NestBinding, NestState } from '@/domain/dazi/nest';
import { nestClient } from '@/services/dazi/nestClient';

export function useNestState(): NestState {
  return useSyncExternalStore(
    (listener) => nestClient.subscribe(listener),
    () => nestClient.getState(),
    () => nestClient.getState(),
  );
}

export function findNestById(state: Pick<NestState, 'nests'>, nestId: string | undefined): Nest | undefined {
  if (!nestId) return undefined;
  return state.nests.find((item) => item.id === nestId);
}

export function findRowBinding(
  state: Pick<NestState, 'bindings'>,
  nestId: string,
  rowId: string,
): NestBinding | undefined {
  return state.bindings.find((b) => b.nestId === nestId && b.rowId === rowId && !b.stopped);
}
