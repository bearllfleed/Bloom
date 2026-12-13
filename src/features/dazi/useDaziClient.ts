/**
 * 订阅 daziClient 状态的 React Hook（配合 useSyncExternalStore）。
 */
import { useSyncExternalStore } from 'react';

import type { ClientState, LocalTeam, Team } from '@/domain/dazi/contract';
import { daziClient } from '@/services/dazi';

export function useDaziState(): ClientState {
  return useSyncExternalStore(
    (listener) => daziClient.subscribe(listener),
    () => daziClient.getState(),
    () => daziClient.getState(),
  );
}

export function findTeam(state: ClientState, teamId: string | undefined): Team | undefined {
  if (!teamId) return undefined;
  return state.teams.find((team) => team.id === teamId);
}

export function findLocalTeam(state: ClientState, teamId: string | undefined): LocalTeam {
  if (!teamId) return {};
  return state.local[teamId] ?? {};
}

export function findBoundTeamForProject(state: ClientState, projectId: string): Team | undefined {
  return state.teams.find((team) => team.phase !== 'ended' && state.local[team.id]?.binding?.projectId === projectId);
}
