/**
 * 打卡用例：打卡、撤销、删除与恢复记录、改备注（需求 5.5、5.13）。
 * 打卡后顺带判断是否"第一次"成为完美日，供今日页播放庆祝。
 */
import { dayOverview } from '@/domain/stats';
import { canCheckIn, dayTargetOf, isCompletingCheckIn, ruleOn, type CheckInBlockReason } from '@/domain/rule';
import type { CheckinRecord, LocalDate } from '@/domain/types';
import { getDatabase } from '@/data/db/client';
import { achievementRepo } from '@/data/repositories/achievementRepo';
import { checkinRepo } from '@/data/repositories/checkinRepo';
import { metaRepo } from '@/data/repositories/metaRepo';
import { clock } from '@/platform/clock';
import { createLogger } from '@/platform/logger';

import { achievementService } from './achievementService';
import { events } from './events';
import { healthWaterService } from './healthWaterService';
import { projectEntities } from './projectData';

const log = createLogger('checkin');

const DEBOUNCE_MS = 250;
const lastTap = new Map<string, number>();

function notifyUndo(projectId: string, date: LocalDate) {
  lastTap.delete(`${projectId}|${date}`);
  achievementRepo.recordUndo(clock.today(), clock.now());
  events.emit({ type: 'checkinChanged', projectId, date });
}

/** 完美日只在第一次达成时庆祝：today 播放全套，past 只让日历格的花弹一下 */
export type PerfectCelebration = 'none' | 'today' | 'past';

export type CheckInResult =
  | {
      ok: true;
      checkinId: string;
      measure?: import('@/domain/types').Measurement;
      countAfter: number;
      target: number | null;
      /** 这一下"打完了"：决定是否弹成绩面板 */
      completing: boolean;
      perfect: PerfectCelebration;
    }
  | { ok: false; reason: CheckInBlockReason | 'tooFast' | 'writeFailed' | 'notFound' | 'chooseWaterSource' };

export const checkinService = {
  checkIn(projectId: string, date: LocalDate, amount?: number, widget?: { id: string; at: number }): CheckInResult {
    const key = `${projectId}|${date}`;
    const now = widget?.at ?? clock.now();
    const entities = projectEntities();
    const project = entities.find((entity) => entity.id === projectId);
    if (!project) return { ok: false, reason: 'notFound' };
    if (healthWaterService.day(project, date)?.source === 'health') return { ok: false, reason: 'chooseWaterSource' };
    const rule = ruleOn(project.ruleVersions, date);
    const target = dayTargetOf(rule);
    const value = rule.measure ? (amount ?? rule.measure.quick ?? 0) : 1;
    if (!Number.isSafeInteger(value) || value <= 0 || value > 99999999) return { ok: false, reason: 'writeFailed' };
    if (!widget && !rule.measure && target === 1 && now - (lastTap.get(key) ?? 0) < DEBOUNCE_MS)
      return { ok: false, reason: 'tooFast' };
    const today = clock.today();
    const counts = checkinRepo.countsByProject(date, date);
    const daily = counts.get(projectId) ?? new Map<LocalDate, number>();
    counts.set(projectId, daily);
    const before = daily.get(date) ?? 0;
    if (!Number.isSafeInteger(before + value)) return { ok: false, reason: 'writeFailed' };
    const verdict = canCheckIn(project, date, today, before);
    if (!verdict.ok) return { ok: false, reason: verdict.reason };

    const items = entities.map((entity) => ({ project: entity, counts: counts.get(entity.id) ?? new Map() }));
    const wasPerfect = dayOverview(items, date).isPerfect;
    if (date !== today) achievementService.flushPending();
    let checkinId: string;
    try {
      checkinId = widget
        ? checkinRepo.insert(projectId, date, 'widget', value, widget.id, now)
        : checkinRepo.insert(projectId, date, 'app', value);
    } catch (error) {
      log.error('写入打卡失败', error);
      return { ok: false, reason: 'writeFailed' };
    }
    if (target === 1) lastTap.set(key, now);
    const countAfter = before + value;
    daily.set(date, countAfter);
    let perfect: PerfectCelebration = 'none';
    if (!wasPerfect && dayOverview(items, date).isPerfect) {
      try {
        if (metaRepo.setOnce(`perfect:${date}`, String(now))) perfect = date === today ? 'today' : 'past';
      } catch (error) {
        log.warn('保存完美日庆祝标记失败', error);
      }
    }
    events.emit({ type: 'checkinChanged', projectId, date, insertedAt: now });
    return {
      ok: true,
      checkinId,
      measure: rule.measure,
      countAfter,
      target,
      completing: rule.measure
        ? target !== null && before < target && countAfter >= target
        : isCompletingCheckIn(rule, countAfter),
      perfect,
    };
  },

  /** 撤销条：删掉刚才那一条 */
  undo(checkinId: string): CheckinRecord | null {
    achievementService.flushPending();
    const record = checkinRepo.deleteById(checkinId);
    if (record) notifyUndo(record.projectId, record.date);
    return record;
  },

  /** 已完成菜单里的"撤销一次"：删除该项目当天最近的一条 */
  undoLatest(projectId: string, date: LocalDate): CheckinRecord | null {
    achievementService.flushPending();
    const record = checkinRepo.deleteLatest(projectId, date);
    if (record) notifyUndo(projectId, date);
    return record;
  },

  undoDay(projectId: string, date: LocalDate): CheckinRecord[] {
    achievementService.flushPending();
    const records = checkinRepo.deleteOnDate(projectId, date);
    if (records.length) notifyUndo(projectId, date);
    return records;
  },

  restoreDay(records: readonly CheckinRecord[]): boolean {
    if (!records.length) return false;
    const { projectId, date } = records[0];
    if (records.some((record) => record.projectId !== projectId || record.date !== date)) return false;
    if (checkinRepo.listOnDate(projectId, date).length) return false;
    getDatabase().withTransactionSync(() => {
      for (const record of records) checkinRepo.restore(record);
    });
    events.emit({ type: 'checkinChanged', projectId, date });
    return true;
  },

  /** 打卡记录页里删除一条，不算撤销 */
  deleteRecord(checkinId: string): CheckinRecord | null {
    achievementService.flushPending();
    const record = checkinRepo.deleteById(checkinId);
    if (record) events.emit({ type: 'checkinChanged', projectId: record.projectId, date: record.date });
    return record;
  },

  restoreRecord(record: CheckinRecord): void {
    achievementService.flushPending();
    checkinRepo.restore(record);
    events.emit({ type: 'checkinChanged', projectId: record.projectId, date: record.date });
  },

  updateValue(id: string, value: number): boolean {
    const previous = checkinRepo.getById(id);
    if (!previous || previous.sessionId || !Number.isSafeInteger(value) || value < 1 || value > 99999999) return false;
    const project = projectEntities().find((entity) => entity.id === previous.projectId);
    if (!project || !ruleOn(project.ruleVersions, previous.date).measure) return false;
    const total = checkinRepo.dailyCounts(previous.projectId, previous.date, previous.date).get(previous.date) ?? 0;
    if (!Number.isSafeInteger(total - (previous.valueMinor ?? 1) + value)) return false;
    try {
      checkinRepo.updateValue(id, value);
      events.emit({ type: 'checkinChanged', projectId: previous.projectId, date: previous.date });
      return true;
    } catch (error) {
      log.warn('更正数值失败', error);
      return false;
    }
  },
  updateNote(checkinId: string, note: string): void {
    const record = checkinRepo.getById(checkinId);
    if (!record) return;
    const trimmed = note.trim();
    checkinRepo.updateNote(checkinId, trimmed === '' ? null : trimmed);
    events.emit({ type: 'checkinChanged', projectId: record.projectId, date: record.date });
  },

  getRecord(checkinId: string): CheckinRecord | null {
    return checkinRepo.getById(checkinId);
  },
};
