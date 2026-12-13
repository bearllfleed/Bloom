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

export const VISIBILITY_OPTIONS: readonly { value: Visibility; label: string; hint: string }[] = [
  { value: 'percent', label: '名称与完成比例', hint: '显示项目名、类型和今日完成比例' },
  { value: 'detail', label: '名称与具体数值', hint: '额外显示今日已完成与目标数值' },
  { value: 'private', label: '仅完成比例', hint: '隐藏名称与类型，他人无法通过此项加入' },
];

export function visibilityLabel(visibility: Visibility): string {
  return VISIBILITY_OPTIONS.find((item) => item.value === visibility)?.label ?? '名称与完成比例';
}

export function kindLabel(kind: ProjectKind): string {
  if (kind === 'seconds') return '时长';
  if (kind === 'amount') return '数值';
  return '次数';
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
  if (!choice) return '只分享你明确勾选并确认的当前进度汇总';
  const name = visibility === 'private' ? '私人项目' : choice.name;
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
    return { canJoin: false, title: '私人项目', joined };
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
    return '项目名称需为 1 到 60 个字符';
  }
  if (unit !== undefined) {
    const unitLength = [...unit.trim()].length;
    if (unitLength < 1 || unitLength > 20) {
      return '项目单位需为 1 到 20 个字符';
    }
  }
  return null;
}

export function findNestById(nests: readonly Nest[], nestId: string | undefined): Nest | undefined {
  if (!nestId) return undefined;
  return nests.find((nest) => nest.id === nestId);
}
