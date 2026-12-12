/**
 * 成就结算（第 3 期文档 3-1、第 3 节）：数据变化后只重算受影响的指标，把新获得的徽章写库。
 * - 首次升级到本期（还没做过基线结算）时，启动先静默结算一次，结果进补发卡；
 * - 导入备份后由 backupService 调用 settleSilently，同样进补发卡；
 * - 新徽章写库时 seen = 0，弹窗（3-3）和补发卡（3-4）展示后再标记已看，杀掉 App 也能补弹；
 * - 停手 1.2 秒后才通知界面展示，连续快速打卡只弹一轮。
 */
import {
  METRIC_GROUPS,
  combineProjectMetrics,
  computeMetrics,
  dayMetrics,
  groupsForTrigger,
  planSettle,
  projectMetricsOf,
  type AchievementInput,
  type AchievementProject,
  type MetricGroup,
  type Metrics,
  type SettlePlan,
} from '@/domain/achievement';
import { achievementRepo, type StoredUnlock } from '@/data/repositories/achievementRepo';
import { checkinRepo } from '@/data/repositories/checkinRepo';
import { metaRepo, PENDING_CHECKINS } from '@/data/repositories/metaRepo';
import type { DailyCounts, ProjectEntity, ProjectSnapshot } from '@/domain/types';
import { clock } from '@/platform/clock';
import { createLogger } from '@/platform/logger';
import { perfTrace } from '@/platform/perfTrace';
import { getDataRevisions } from '@/stores/dataVersion';
import { usePrefs } from '@/stores/prefsStore';

import { events } from './events';
import { completionDays, projectData, resetProjectData } from './projectData';

const log = createLogger('achievement');

/** 停手多久后展示新徽章（验收 A3-05） */
export const PRESENT_DELAY_MS = 1200;

/** 做过基线结算的标记；在 meta 表里，随备份一起走 */
const BASELINE_KEY = 'achievement_baseline_at';

const ALL_GROUPS: ReadonlySet<MetricGroup> = new Set(METRIC_GROUPS);

const perProject = new WeakMap<
  ProjectSnapshot,
  { counts: DailyCounts; key: string; metrics: ReturnType<typeof projectMetricsOf> }
>();

function achievementProject(project: ProjectEntity, counts: DailyCounts): AchievementProject {
  return {
    project,
    counts,
    iconId: project.iconId,
    reminderTimes: project.reminders.filter((reminder) => reminder.enabled).map((reminder) => reminder.time),
    hasReminder: project.reminders.length > 0,
    rerun: project.previousProjectId !== null,
  };
}

function metricsKey(input: AchievementInput) {
  return `${input.today}:${input.settings.weekStart}:${input.dayEndHour}:${getDataRevisions().clock}`;
}

export function warmAchievementProject(project: ProjectEntity, counts: DailyCounts) {
  const { weekStart, dayEndHour } = usePrefs.getState();
  const input: AchievementInput = {
    today: clock.today(),
    settings: { weekStart },
    dayEndHour,
    projects: [achievementProject(project, counts)],
    moods: [],
    checkins: [],
    counters: { backupExports: 0, pauseResumes: 0, maxUndosInDay: 0 },
  };
  const key = metricsKey(input);
  const cached = perProject.get(project);
  if (cached?.counts === counts && cached.key === key) return;
  const checkins = counts.size ? (checkinRepo.achievementFacts([project.id]).get(project.id) ?? []) : [];
  perProject.set(project, { key, counts, metrics: projectMetricsOf({ ...input, checkins }) });
}

const combinedMetrics = new WeakMap<ReturnType<typeof projectData>, { key: string; value: Metrics }>();
const projectMetrics = new WeakMap<ProjectEntity[], { today: string; value: Metrics }>();

function metricsFor(groups: ReadonlySet<MetricGroup>): Metrics {
  const { weekStart, dayEndHour } = usePrefs.getState();
  const needsProjects = [...groups].some((group) => group !== 'mood' && group !== 'counters');
  const items = needsProjects ? projectData().items : [];
  const input: AchievementInput = {
    today: clock.today(),
    settings: { weekStart },
    dayEndHour,
    projects: items.map(({ project, counts }) => achievementProject(project, counts)),
    checkins: [],
    moods: groups.has('mood') ? achievementRepo.listMoodFacts() : [],
    counters: groups.has('counters')
      ? achievementRepo.counters()
      : { backupExports: 0, pauseResumes: 0, maxUndosInDay: 0 },
  };
  if (!groups.has('checkins') || items.length === 0) return computeMetrics(input, groups);
  const key = metricsKey(input);
  const data = projectData();
  const remaining = new Set(groups);
  for (const group of ['checkins', 'streaks', 'graduation', 'days', 'projects'] as const) remaining.delete(group);
  const extra = computeMetrics(input, remaining);
  if (groups.has('projects')) {
    let cached = projectMetrics.get(data.entities);
    if (cached?.today !== input.today) {
      cached = { today: input.today, value: computeMetrics(input, new Set(['projects'])) };
      projectMetrics.set(data.entities, cached);
    }
    Object.assign(extra, cached.value);
  }
  const combined = combinedMetrics.get(data);
  if (combined?.key === key) return { ...combined.value, ...extra };
  const totals = completionDays();
  const parts: ReturnType<typeof projectMetricsOf>[] = [];
  const missing: AchievementProject[] = [];
  for (const item of input.projects) {
    const { project, counts } = item;
    const cached = perProject.get(project);
    if (cached?.key === key && cached.counts === counts) parts.push(cached.metrics);
    else missing.push(item);
  }
  const ids = missing.filter((item) => item.counts.size > 0).map((item) => item.project.id);
  const facts = ids.length ? checkinRepo.achievementFacts(ids) : null;
  for (const item of missing) {
    const { project, counts } = item;
    const metrics = projectMetricsOf({
      ...input,
      projects: [item],
      checkins: facts?.get(project.id) ?? [],
    });
    perProject.set(project, { key, counts, metrics });
    parts.push(metrics);
  }
  const value = {
    ...combineProjectMetrics(parts, new Set(totals.keys())),
    ...dayMetrics(input, data.overview, Math.max(0, ...totals.values())),
  };
  combinedMetrics.set(data, { key, value });
  return { ...value, ...extra };
}

let presentTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

export interface AchievementGallerySnapshot {
  unlocks: StoredUnlock[];
  owned: ReadonlySet<string>;
  progress: Metrics;
}

let galleryCache: { key: string; snapshot: AchievementGallerySnapshot } | null = null;

function galleryRevisionKey(): string {
  const revisions = getDataRevisions();
  const { weekStart, dayEndHour } = usePrefs.getState();
  return [
    revisions.projects,
    revisions.checkins,
    revisions.moods,
    revisions.achievements,
    revisions.clock,
    weekStart,
    dayEndHour,
  ].join(':');
}

/** 有新徽章、或者还在等停手时重新计时 */
function schedulePresent(delay = PRESENT_DELAY_MS): void {
  if (presentTimer) clearTimeout(presentTimer);
  presentTimer = setTimeout(() => {
    presentTimer = null;
    listeners.forEach((listener) => listener());
  }, delay);
}

function settle(groups: ReadonlySet<MetricGroup>, silent: boolean, now = clock.now()): SettlePlan | null {
  try {
    const plan = planSettle({
      metrics: metricsFor(groups),
      owned: achievementRepo.listUnlocks(),
      now,
      dayEndHour: usePrefs.getState().dayEndHour,
      silent,
    });
    if (plan.presentation !== null) {
      achievementRepo.insertUnlocks(plan.ids, now, { silent, presentation: plan.presentation });
      events.emit({ type: 'achievementChanged' });
      log.info(`获得徽章 ${plan.ids.join('、')}${silent ? '（补发）' : ''}`);
    }
    if (plan.presentation !== null || presentTimer)
      schedulePresent(Math.max(0, PRESENT_DELAY_MS - Math.max(0, clock.now() - now)));
    return plan;
  } catch (error) {
    // 结算失败不能影响打卡等主流程；下次数据变化时会再结算
    log.warn('成就结算失败', error);
    return null;
  }
}

let started = false;
let pendingAt: number | null = null;
let settlementTimer: ReturnType<typeof setTimeout> | null = null;
let pendingRevision = 0;

function queueSettlement(timestamp: number) {
  pendingAt = timestamp;
  pendingRevision++;
  if (presentTimer) schedulePresent();
  if (settlementTimer !== null) return;
  let revision = -1;
  let index = 0;
  const advance = () => {
    const slice = perfTrace.begin('interaction.settlement.slice');
    try {
      if (revision !== pendingRevision) {
        revision = pendingRevision;
        index = 0;
      }
      const { items } = projectData();
      const start = performance.now();
      while (index < items.length) {
        const { project, counts } = items[index++];
        warmAchievementProject(project, counts);
        if (performance.now() - start >= 4 || index % 4 === 0) {
          settlementTimer = setTimeout(advance, 16);
          return;
        }
      }
    } catch (error) {
      log.warn('分批计算成就失败', error);
    } finally {
      perfTrace.end(slice);
    }
    flushPending();
  };
  settlementTimer = setTimeout(advance, 380);
}

function cancelPending() {
  if (settlementTimer !== null) clearTimeout(settlementTimer);
  settlementTimer = null;
  pendingAt = null;
}

function flushPending() {
  if (pendingAt === null) return;
  const now = pendingAt;
  cancelPending();
  const span = perfTrace.begin('interaction.settlement');
  const plan = settle(groupsForTrigger('checkinChanged'), false, now);
  perfTrace.end(span);
  if (!plan) return;
  try {
    metaRepo.set(PENDING_CHECKINS, '0');
  } catch (error) {
    log.warn('清理待结算标记失败', error);
  }
}

export const achievementService = {
  flushPending,
  /** 启动时调用一次：必要时先做基线静默结算，再订阅数据事件 */
  start(): void {
    if (started) return;
    started = true;
    if (metaRepo.get(BASELINE_KEY) === null) this.settleSilently();
    else {
      const timestamp = Number(metaRepo.get(PENDING_CHECKINS));
      if (Number.isFinite(timestamp) && timestamp > 0) {
        pendingAt = timestamp;
        flushPending();
      }
    }
    events.subscribe((event) => {
      if (event.type === 'checkinChanged' && event.insertedAt !== undefined) {
        queueSettlement(event.insertedAt);
      } else if (event.type === 'projectChanged' || event.type === 'projectsChanged') {
        settle(groupsForTrigger('projectChanged'), false);
      } else if (event.type === 'checkinChanged' && pendingAt !== null) {
        flushPending();
      } else if (event.type === 'checkinChanged' || event.type === 'moodChanged' || event.type === 'dataReplaced') {
        settle(groupsForTrigger(event.type), false);
      }
    });
  },

  /** 静默结算：首次升级到本期、导入备份后。新徽章全部进补发卡 */
  settleSilently(): SettlePlan | null {
    cancelPending();
    resetProjectData();
    galleryCache = null;
    const plan = settle(ALL_GROUPS, true);
    if (plan) {
      metaRepo.set(BASELINE_KEY, String(clock.now()));
      metaRepo.set(PENDING_CHECKINS, '0');
    }
    return plan;
  },

  /** 计数器变了但没有数据事件时调用（如导出备份） */
  settleCounters(): void {
    settle(new Set<MetricGroup>(['counters']), false);
    events.emit({ type: 'achievementChanged' });
  },

  /** 全部已获徽章，按获得时间、编号排列 */
  unlocked(): StoredUnlock[] {
    return achievementRepo.listUnlocks();
  },

  /** 成就馆的进度条：当前各项指标的数值（只读，不改任何状态） */
  progress(): Metrics {
    return this.gallerySnapshot().progress;
  },

  /** 成就馆一次读取完整展示数据，并按相关修订复用结果。 */
  gallerySnapshot(): AchievementGallerySnapshot {
    const key = galleryRevisionKey();
    if (!galleryCache || galleryCache.key !== key) {
      const unlocks = achievementRepo.listUnlocks();
      galleryCache = {
        key,
        snapshot: {
          unlocks,
          owned: new Set(unlocks.map((unlock) => unlock.id)),
          progress: metricsFor(ALL_GROUPS),
        },
      };
    }
    return galleryCache.snapshot;
  },

  /** 还没展示过的新徽章，按获得顺序 */
  unseen(): StoredUnlock[] {
    return achievementRepo.listUnlocks().filter((u) => !u.seen);
  },

  markSeen(ids: readonly string[]): void {
    achievementRepo.markSeen(ids);
    if (ids.length > 0) events.emit({ type: 'achievementChanged' });
  },

  /** 新徽章可以展示了（停手 1.2 秒后）；返回取消订阅 */
  onUnlocked(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
