/**
 * 成就解锁呈递（窗边日记新版 — docs/window-journal/feedback.md 4.3 & 5）：
 * - 新成就静默记入 useNewBadges 未读集合，并以非阻塞顶部「小画签」轻轻提醒；
 * - 多枚解锁自动合并为「收到了 N 幅新纪念画」，不打断日常打卡、不抢占 5 秒撤销条；
 * - 用户主动点开单幅纪念画时，再由图鉴详情页播放一次「展画」短音与轻触。
 */
import { router } from 'expo-router';

import { achievementService } from '@/services/achievementService';
import { useNewBadges } from '@/stores/achievementSignals';
import { overlay } from '@/stores/overlayQueue';

import { createPresentationQueue } from './presentationFlow';
import { UnlockBookmark } from './UnlockBookmark';

/** 打开成就图鉴页并定位到某幅画 */
export function openAchievementMuseum(id?: string): void {
  router.navigate(id ? { pathname: '/achievements', params: { focus: id } } : '/achievements');
}

let presenting = false;

export function presentPendingUnlocks(): void {
  if (presenting) return;
  const queue = createPresentationQueue({
    unseen: () => achievementService.unseen(),
    markSeen: (ids) => achievementService.markSeen(ids),
  });
  if (queue.total() === 0) return;

  const ids = queue.finishAll();
  if (ids.length === 0) return;
  presenting = true;
  useNewBadges.getState().add(ids);

  overlay.enqueue('achievement', (close) => (
    <UnlockBookmark
      ids={ids}
      onDismiss={() => {
        presenting = false;
        close();
      }}
      onOpen={() => {
        presenting = false;
        close();
        openAchievementMuseum(ids[0]);
      }}
    />
  ));
}

/** 仅用于测试与首屏重置 */
export function resetPresentation(): void {
  presenting = false;
}
