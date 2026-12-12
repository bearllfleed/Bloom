import {
  healthWaterRepo,
  waterDataset,
  type StoredWaterSample,
  type WaterBinding,
} from '@/data/repositories/healthWaterRepo';
import { checkinRepo } from '@/data/repositories/checkinRepo';
import { projectRepo } from '@/data/repositories/projectRepo';
import { addDays, logicalDateOf, maxDate } from '@/domain/date';
import { effectiveWater } from '@/domain/healthWater';
import { ruleOn, visibilityOn } from '@/domain/rule';
import type { ProjectEntity } from '@/domain/types';
import { clock } from '@/platform/clock';
import { canReadWater, waterBridge } from '@/platform/healthWater';
import { usePrefs } from '@/stores/prefsStore';
import { getDataRevisions } from '@/stores/dataVersion';
import { events } from './events';

interface WaterPreview {
  binding: WaterBinding;
  samples: StoredWaterSample[];
  deleted: Set<string>;
}

let cachedBinding: { key: string; value: WaterBinding | null } | undefined;
let generation = 0;
let refreshing = false;

export function waterBinding() {
  const revisions = getDataRevisions();
  const key = `${revisions.projects}:${revisions.checkins}`;
  if (cachedBinding?.key !== key) {
    let value: WaterBinding | null;
    try {
      value = healthWaterRepo.binding();
    } catch {
      value = null;
    }
    cachedBinding = { key, value };
  }
  return cachedBinding.value;
}

function publish() {
  cachedBinding = undefined;
  events.emit({ type: 'waterChanged' });
}

export function pruneWaterSnapshots() {
  cachedBinding = undefined;
  try {
    healthWaterRepo.prune();
  } catch {
    return;
  }
}

export function waterMeasure(project: ProjectEntity, date: string) {
  const measure = ruleOn(project.ruleVersions, date).measure;
  return measure?.mode === 'amount' && /^(ml|毫升)$/i.test(project.unit.trim()) ? measure : null;
}

async function read(binding: WaterBinding): Promise<WaterPreview | null> {
  const bridge = waterBridge();
  if (!bridge || !canReadWater()) return null;
  const samples = new Map<string, StoredWaterSample>();
  const deleted = new Set<string>();
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: binding.timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const cutoffMs = binding.cutoff * 3_600_000;
  let cursor: string | null = binding.cursor || null;
  for (let pageIndex = 0; pageIndex < 30; pageIndex++) {
    const page = await bridge.readPage(binding.fromMs, cursor);
    if (!page || (page.hasMore && page.cursor === cursor)) return null;
    const now = clock.systemNow();
    for (const sample of page.samples) {
      if (!Number.isFinite(sample.at) || sample.at > now || !Number.isFinite(sample.ml) || sample.ml <= 0) continue;
      const parts = formatter.formatToParts(sample.at - cutoffMs);
      const part = (type: string) => parts.find((entry) => entry.type === type)?.value;
      const date = `${part('year')}-${part('month')}-${part('day')}`;
      if (date >= binding.fromDate) samples.set(sample.id, { id: sample.id, date, ml: sample.ml });
    }
    for (const id of page.deleted) deleted.add(id);
    cursor = page.cursor;
    if (!page.hasMore) {
      return {
        binding: { ...binding, cursor, refreshedAt: clock.systemNow() },
        samples: [...samples.values()].filter((sample) => !deleted.has(sample.id)),
        deleted,
      };
    }
  }
  return null;
}

export const healthWaterService = {
  async preview(project: ProjectEntity, days: number) {
    try {
      const bridge = waterBridge();
      const today = logicalDateOf(clock.systemNow(), clock.dayEndHour);
      const measure = waterMeasure(project, today);
      const existing = waterBinding();
      if (
        !bridge ||
        !canReadWater() ||
        !measure ||
        existing ||
        project.startDate > today ||
        project.status !== 'active' ||
        !Number.isInteger(days)
      )
        return null;
      const fromDate = maxDate(project.startDate, addDays(today, -Math.max(0, Math.min(29, days - 1))));
      const cutoff = usePrefs.getState().dayEndHour;
      const dataset = waterDataset();
      if (!(await bridge.requestRead())) return null;
      return await read({
        projectId: project.id,
        dataset,
        fromDate,
        cutoff,
        precision: measure.precision,
        fromMs: clock.timestampAt(fromDate, `${String(cutoff).padStart(2, '0')}:00`),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'UTC',
        cursor: '',
        refreshedAt: 0,
        enabled: 1,
      });
    } catch {
      return null;
    }
  },
  connect(preview: WaterPreview) {
    try {
      const { binding, samples, deleted } = preview;
      const project = projectRepo.getEntity(binding.projectId);
      if (
        !canReadWater() ||
        waterBinding() ||
        !samples.length ||
        binding.dataset !== waterDataset() ||
        !project ||
        project.status !== 'active' ||
        waterMeasure(project, clock.today())?.precision !== binding.precision
      )
        return false;
      if (!healthWaterRepo.save(binding, samples, deleted, true)) return false;
      publish();
      return true;
    } catch {
      return false;
    }
  },
  async refresh(): Promise<'updated' | 'unchanged' | 'unavailable'> {
    if (refreshing || !canReadWater()) return 'unavailable';
    const binding = waterBinding();
    if (!binding?.enabled) return 'unavailable';
    const version = generation;
    refreshing = true;
    try {
      const result = await read(binding);
      if (!result || version !== generation || !waterBinding()?.enabled || binding.dataset !== waterDataset())
        return 'unavailable';
      if (!projectRepo.getEntity(binding.projectId)) return 'unavailable';
      if (!result.samples.length && !result.deleted.size) return 'unchanged';
      if (!healthWaterRepo.save(result.binding, result.samples, result.deleted, false)) return 'unavailable';
      publish();
      return 'updated';
    } catch {
      return 'unavailable';
    } finally {
      refreshing = false;
    }
  },
  stop(remove: boolean) {
    try {
      generation++;
      healthWaterRepo.stop(remove);
      publish();
      return true;
    } catch {
      return false;
    }
  },
  async resume() {
    const binding = waterBinding();
    const bridge = waterBridge();
    if (!binding || binding.enabled || !bridge || !canReadWater()) return false;
    const version = generation;
    try {
      if (!(await bridge.requestRead())) return false;
      const result = await read(binding);
      if (
        !result ||
        (!result.samples.length && !result.deleted.size) ||
        version !== generation ||
        binding.dataset !== waterDataset()
      )
        return false;
      if (!healthWaterRepo.save({ ...result.binding, enabled: 1 }, result.samples, result.deleted, false)) return false;
      publish();
      return true;
    } catch {
      return false;
    }
  },
  days(project: ProjectEntity, date?: string) {
    const binding = waterBinding();
    if (binding?.projectId !== project.id) return [];
    try {
      return healthWaterRepo
        .days(binding.precision, date)
        .filter(
          (day) =>
            Number.isSafeInteger(day.total) &&
            day.total > 0 &&
            day.date <= clock.today() &&
            waterMeasure(project, day.date)?.precision === binding.precision &&
            (!date || day.date === date),
        );
    } catch {
      return [];
    }
  },
  day(project: ProjectEntity, date: string) {
    const water = this.days(project, date)[0];
    if (!water || !visibilityOn(project, date).visible) return null;
    const manual = checkinRepo.dailyCounts(project.id, date, date).get(date) ?? 0;
    return { health: water.total, manual, ...effectiveWater(manual, water.total, water.preference) };
  },
  choose(project: ProjectEntity, date: string, source: 'manual' | 'health') {
    try {
      if (!this.day(project, date)) return false;
      healthWaterRepo.choose(date, source);
      publish();
      return true;
    } catch {
      return false;
    }
  },
};
