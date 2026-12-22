/**
 * 心情用例：保存、删除、草稿与查询（第 3 期 3-8；验收 A3-12、A3-15）。
 * 照片压缩交给界面在保存前调用 platform/media.process；这里负责入库、清理孤立文件与发事件。
 * 撤销打卡不经过本服务，因此不会删除心情。
 */
import {
  canSaveMood,
  MAX_MOOD_PHOTOS,
  moodDraftKey,
  normalizeMoodText,
  truncateMoodText,
  type MoodContent,
  type MoodEntity,
  type MoodFace,
  type MoodPhoto,
  type MoodProjectRef,
} from '@/domain/mood';
import type { LocalDate } from '@/domain/types';
import { moodRepo } from '@/data/repositories/moodRepo';
import { projectRepo } from '@/data/repositories/projectRepo';
import { kv } from '@/platform/kv';
import { media } from '@/platform/media';

import { getDataRevisions } from '@/stores/dataVersion';
import { events } from './events';

export interface MoodInput {
  /** 传入则更新已有心情，不传或 null 仅在当日尚无心情时新建 */
  id?: string | null;
  date: LocalDate;
  face: MoodFace | null;
  text: string;
  /** 已由 media.process 压缩并落盘的照片，顺序即展示顺序 */
  photos: readonly MoodPhoto[];
  /** 关联的项目 id（0~N 个） */
  projectIds: readonly string[];
}

export type MoodDraft = MoodContent;

let journal: { revision: number; rows: MoodEntity[] } | undefined;

export const moodService = {
  resolveEditor(date: LocalDate | null, moodId: string | null): { date: LocalDate; saved: MoodEntity | null } | null {
    if (moodId) {
      const saved = moodRepo.getById(moodId);
      return saved ? { date: saved.date, saved } : null;
    }
    if (!date) return null;
    return { date, saved: moodRepo.getForDate(date) };
  },

  /**
   * 保存（传入 id 时为编辑，否则新建）。内容无效或当天记录发生冲突时返回 null。
   * 保存成功后删除被替换掉的照片文件，并清除对应草稿。
   */
  saveDraft(input: MoodInput): MoodEntity | null {
    const text = normalizeMoodText(truncateMoodText(input.text).text);
    const photos = input.photos.slice(0, MAX_MOOD_PHOTOS);
    if (!canSaveMood({ face: input.face, text, photoCount: photos.length })) return null;

    const moodId = input.id ?? null;
    const previous = moodId ? moodRepo.getById(moodId) : null;
    const previousSnapshots = new Map(previous?.projects.map((p) => [p.projectId, p.projectNameSnapshot]) ?? []);
    const projects: MoodProjectRef[] = [];
    const ids = [...new Set(input.projectIds.filter(Boolean))];
    const names = projectRepo.namesById(ids);
    for (const projectId of ids) {
      const snapshot = names.get(projectId) ?? previousSnapshots.get(projectId) ?? null;
      if (snapshot !== null) projects.push({ projectId, projectNameSnapshot: snapshot });
    }

    const saved = moodRepo.save({
      id: moodId,
      date: input.date,
      face: input.face,
      text,
      photos,
      projects,
    });
    if (!saved) return null;

    // 数据库已经指向新照片后再清理旧文件；即使删除失败，也不会出现记录指向不存在的文件
    const kept = new Set(photos.map((photo) => photo.id));
    for (const photo of previous?.photos ?? []) {
      if (!kept.has(photo.id)) media.remove(photo.fileName);
    }
    moodService.clearLocalDraft(input.date, moodId);
    events.emit({ type: 'moodChanged', date: input.date, moodId: saved.id });
    return saved;
  },

  /** 删除心情与全部照片文件；不存在时返回 false */
  delete(id: string): boolean {
    const mood = moodRepo.getById(id);
    if (!mood) return false;
    moodRepo.delete(id);
    for (const photo of mood.photos) media.remove(photo.fileName);
    events.emit({ type: 'moodChanged', date: mood.date, moodId: mood.id });
    return true;
  },

  getById(id: string): MoodEntity | null {
    return moodRepo.getById(id);
  },

  reviewRows(from: string, to: string) {
    return moodRepo.reviewRows(from, to);
  },
  recent(today: LocalDate) {
    // 同一天至多一篇，只加载今天和最近七篇所需的照片与关联项目。
    const rows = moodRepo.recentThrough(today, 8);
    const todayMood = rows[0]?.date === today ? rows[0] : null;
    return { todayMood, recent: todayMood ? rows.slice(1) : rows.slice(0, 7) };
  },

  list(filter: { hasPhotos?: boolean } = {}): MoodEntity[] {
    if (filter.hasPhotos) return moodRepo.list(filter);
    const revision = getDataRevisions().moods;
    if (journal?.revision === revision) return journal.rows.slice();
    const rows = moodRepo.list(filter);
    journal = undefined;
    if (rows.length <= 1000) {
      for (const row of rows) {
        row.photos.forEach(Object.freeze);
        row.projects.forEach(Object.freeze);
        Object.freeze(row.photos);
        Object.freeze(row.projects);
        Object.freeze(row);
      }
      journal = { revision, rows };
      return rows.slice();
    }
    return rows;
  },

  listForProject(projectId: string): MoodEntity[] {
    return moodRepo.listForProject(projectId);
  },

  getForDate(date: LocalDate): MoodEntity | null {
    return moodRepo.getForDate(date);
  },

  hasForDate(date: LocalDate): boolean {
    return moodRepo.hasForDate(date);
  },

  count(): number {
    return moodRepo.count();
  },

  /** 草稿只存在 kv 里，不写数据库；键由日期和已有心情 id 共同决定 */
  saveLocalDraft(date: LocalDate, moodId: string | null, draft: MoodDraft): void {
    kv.setJSON(moodDraftKey(date, moodId), draft);
  },

  readLocalDraft(date: LocalDate, moodId: string | null): MoodDraft | null {
    return kv.getJSON<MoodDraft>(moodDraftKey(date, moodId));
  },

  /** 保存成功或用户明确放弃时调用 */
  clearLocalDraft(date: LocalDate, moodId: string | null): void {
    kv.remove(moodDraftKey(date, moodId));
  },
};
