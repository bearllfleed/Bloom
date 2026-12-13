/**
 * 搭子提醒模板替换钩子：零依赖、零副作用，供 reminderService 在排期时替换本人已有提醒文案。
 * 未连接搭子时保持为空，对个人提醒没有任何影响。
 */
import type { PlannedNotice } from '@/domain/reminder';

export type DaziNoticeTransformer = (notices: readonly PlannedNotice[]) => PlannedNotice[];

let transformer: DaziNoticeTransformer | null = null;

export const daziReminderTransform = {
  set(next: DaziNoticeTransformer | null): void {
    transformer = next;
  },

  apply(notices: PlannedNotice[]): PlannedNotice[] {
    return transformer ? transformer(notices) : notices;
  },
};
