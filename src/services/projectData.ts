import { checkinRepo } from '@/data/repositories/checkinRepo';
import { projectRepo } from '@/data/repositories/projectRepo';
import { completionTotals } from '@/domain/achievement';
import { mergeWaterCounts } from '@/domain/healthWater';
import { isDayCompleted, ruleOn, visibilityOn } from '@/domain/rule';
import { dayOverview, streakOf, type DayOverview, type StreakResult } from '@/domain/stats';
import type { DailyCounts, ProjectEntity, RuleSettings } from '@/domain/types';
import { checkinChangeAt, getDataRevisions } from '@/stores/dataVersion';
import { healthWaterService, waterBinding } from './healthWaterService';

const EMPTY: DailyCounts = new Map();
let projects: { revision: number; entities: ProjectEntity[] } | undefined;
let snapshot: ReturnType<typeof buildSnapshot> | undefined;
let progressSnapshot:
  { manual: ReturnType<typeof buildSnapshot>; clock: number; value: ReturnType<typeof buildSnapshot> } | undefined;

export function resetProjectData() {
  projects = undefined;
  snapshot = undefined;
  progressSnapshot = undefined;
}

export function progressData() {
  const manual = projectData();
  const clockRevision = getDataRevisions().clock;
  if (progressSnapshot?.manual === manual && progressSnapshot.clock === clockRevision) return progressSnapshot.value;
  const linked = waterBinding()?.projectId;
  const project = linked ? manual.entities.find((entity) => entity.id === linked) : undefined;
  if (!project) {
    progressSnapshot = { manual, clock: clockRevision, value: manual };
    return manual;
  }
  const counts = new Map(manual.counts);
  const days = healthWaterService.days(project).filter(({ date }) => visibilityOn(project, date).visible);
  counts.set(project.id, mergeWaterCounts(counts.get(project.id) ?? EMPTY, days));
  const value = buildSnapshot(manual.entities, counts, manual.revision);
  progressSnapshot = { manual, clock: clockRevision, value };
  return value;
}

export function projectEntities() {
  const revision = getDataRevisions().projects;
  if (projects?.revision !== revision) projects = { revision, entities: projectRepo.listEntities() };
  return projects.entities;
}

function buildSnapshot(
  entities: ProjectEntity[],
  counts: Map<string, DailyCounts>,
  revision: number,
  days = new Map<string, Map<string, DayOverview>>(),
  totals?: Map<string, number>,
) {
  const items = entities.map((project) => ({ project, counts: counts.get(project.id) ?? EMPTY }));
  const overview = (date: string) => {
    const month = date.slice(0, 7);
    let bucket = days.get(month);
    if (!bucket) {
      bucket = new Map();
      days.set(month, bucket);
    }
    const cached = bucket.get(date);
    if (cached) return cached;
    const result = dayOverview(items, date);
    bucket.set(date, result);
    return result;
  };
  return { entities, counts, items, revision, days, overview, totals };
}

export function completionDays() {
  const data = projectData();
  data.totals ??= completionTotals(data.items);
  return data.totals;
}

export function projectData() {
  const entities = projectEntities();
  const revision = getDataRevisions().checkins;
  if (snapshot?.entities === entities && snapshot.revision === revision) return snapshot;

  const changed =
    snapshot?.entities === entities && snapshot.revision + 1 === revision ? checkinChangeAt(revision) : null;
  if (snapshot && changed) {
    const { projectId, date } = changed;
    const counts = new Map(snapshot.counts);
    const daily = new Map(counts.get(projectId));
    const count = checkinRepo.dailyCounts(projectId, date, date).get(date);
    if (count) daily.set(date, count);
    else daily.delete(date);
    if (daily.size) counts.set(projectId, daily);
    else counts.delete(projectId);
    const days = new Map(snapshot.days);
    // Unchanged months have the same inputs in both snapshots. Isolate the
    // changed month even if that particular day has not been computed yet.
    const month = date.slice(0, 7);
    const bucket = days.get(month);
    if (bucket) {
      const updated = new Map(bucket);
      updated.delete(date);
      days.set(month, updated);
    }
    const totals = snapshot.totals && new Map(snapshot.totals);
    if (totals) {
      let recorded = false;
      let done = 0;
      for (const project of entities) {
        const count = counts.get(project.id)?.get(date);
        if (!count) continue;
        recorded = true;
        if (isDayCompleted(ruleOn(project.ruleVersions, date), count)) done++;
      }
      if (recorded) totals.set(date, done);
      else totals.delete(date);
    }
    snapshot = buildSnapshot(entities, counts, revision, days, totals);
  } else {
    const counts = checkinRepo.countsByProject();
    const liveIds = new Set(entities.map((project) => project.id));
    for (const id of counts.keys()) if (!liveIds.has(id)) counts.delete(id);
    snapshot = buildSnapshot(entities, counts, revision);
  }
  return snapshot;
}

const streaks = new WeakMap<ProjectEntity, { key: string; counts: DailyCounts; result: StreakResult }>();

export function projectStreak(project: ProjectEntity, today: string, settings: RuleSettings) {
  const counts = progressData().counts.get(project.id) ?? EMPTY;
  const key = `${today}:${settings.weekStart}`;
  const cached = streaks.get(project);
  if (cached?.counts === counts && cached.key === key) return cached.result;
  const result = streakOf(project, counts, today, settings);
  streaks.set(project, { key, counts, result });
  return result;
}
