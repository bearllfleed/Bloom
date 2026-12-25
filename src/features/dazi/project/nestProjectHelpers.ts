/**
 * 搭子项目关联纯辅助逻辑：可见范围选项、进度预览、行加入资格与跨组复用校验。
 */
import type {
  Nest,
  NestBinding,
  NestChoice,
  NestRow,
  NestState,
  Participant,
  ProjectKind,
  Snapshot,
  Visibility,
} from '@/domain/dazi/nest';
import { translate } from '@/i18n/core';

const t = (key: string) => translate(`project.helpers.${key}`, { ns: 'dazi' });

export const VISIBILITY_OPTIONS: readonly { value: Visibility; readonly label: string; readonly hint: string }[] = [
  {
    value: 'percent',
    get label() {
      return t('visibility.percent.label');
    },
    get hint() {
      return t('visibility.percent.hint');
    },
  },
  {
    value: 'detail',
    get label() {
      return t('visibility.detail.label');
    },
    get hint() {
      return t('visibility.detail.hint');
    },
  },
  {
    value: 'private',
    get label() {
      return t('visibility.private.label');
    },
    get hint() {
      return t('visibility.private.hint');
    },
  },
];

export function visibilityLabel(visibility: Visibility): string {
  return VISIBILITY_OPTIONS.find((item) => item.value === visibility)?.label ?? t('visibility.percent.label');
}

export function kindLabel(kind: ProjectKind): string {
  if (kind === 'seconds') return t('kind.seconds');
  if (kind === 'amount') return t('kind.amount');
  return t('kind.count');
}

export function formatSnapshotProgress(snapshot: Snapshot | undefined, visibility: Visibility): string {
  const percent = Math.max(0, Math.min(100, Math.round(snapshot?.percent ?? 0)));
  if (visibility === 'detail' && snapshot?.detail) {
    return `${snapshot.detail.value} / ${snapshot.detail.target} ${snapshot.detail.unit}`;
  }
  return `${percent}%`;
}

export function buildSharePreviewText(
  choice: Pick<NestChoice, 'name' | 'progress'> | undefined,
  visibility: Visibility,
): string {
  if (!choice) return t('previewFallback');
  const name = visibility === 'private' ? t('privateTitle') : choice.name;
  return `${name} · ${formatSnapshotProgress(choice.progress, visibility)}`;
}

export interface RowPublicMeta {
  canJoin: boolean;
  title: string;
  kind?: ProjectKind;
  joined: boolean;
}

export function rowPublicMeta(row: NestRow, me: string): RowPublicMeta {
  const joined = row.participants.some((participant) => participant.memberId === me);
  const publicParticipant = row.participants.find(
    (participant): participant is Extract<Participant, { visibility: 'percent' | 'detail' }> =>
      participant.visibility !== 'private',
  );
  if (!publicParticipant) {
    return { canJoin: false, title: t('privateTitle'), joined };
  }
  return {
    canJoin: !joined,
    title: publicParticipant.name,
    kind: publicParticipant.kind,
    joined,
  };
}

export function activeBindingsForProject(
  state: Pick<NestState, 'nests' | 'bindings'>,
  projectId: string,
): NestBinding[] {
  const nestIds = new Set(state.nests.map((nest) => nest.id));
  return state.bindings.filter(
    (binding) => binding.projectId === projectId && !binding.stopped && nestIds.has(binding.nestId),
  );
}

export function activeBindingInNest(
  state: Pick<NestState, 'nests' | 'bindings'>,
  projectId: string,
  nestId: string,
): NestBinding | undefined {
  return activeBindingsForProject(state, projectId).find((binding) => binding.nestId === nestId);
}

export function hasCrossNestConflict(
  state: Pick<NestState, 'nests' | 'bindings'>,
  projectId: string,
  targetNestId: string,
): boolean {
  return activeBindingsForProject(state, projectId).some((binding) => binding.nestId !== targetNestId);
}

export function validateShareProjectLimits(name: string, unit?: string): string | null {
  const nameLength = [...name.trim()].length;
  if (nameLength < 1 || nameLength > 60) {
    return t('nameLengthRange');
  }
  if (unit !== undefined) {
    const unitLength = [...unit.trim()].length;
    if (unitLength < 1 || unitLength > 20) {
      return t('unitLengthRange');
    }
  }
  return null;
}

export function findNestById(nests: readonly Nest[], nestId: string | undefined): Nest | undefined {
  if (!nestId) return undefined;
  return nests.find((nest) => nest.id === nestId);
}
