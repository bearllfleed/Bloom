/**
 * 心情、关联项目与照片仓储：完整心情查询、按 id 保存、照片与项目关联的事务替换。
 * mood_projects 对项目使用软引用，项目删除后仍保留 project_name_snapshot。
 */
import type { LocalDate } from '@/domain/types';
import type { MoodEntity, MoodFace, MoodPhoto, MoodProjectRef } from '@/domain/mood';
import { clock } from '@/platform/clock';
import { newId } from '@/utils/id';

import { getDatabase } from '../db/client';

interface MoodRow {
  id: string;
  date: LocalDate;
  face: MoodFace | null;
  text: string;
  created_at: number;
  updated_at: number;
}

interface MoodProjectRow {
  mood_id: string;
  project_id: string;
  project_name_snapshot: string;
  sort_order: number;
}

interface PhotoRow {
  id: string;
  mood_id: string;
  file_name: string;
  width: number;
  height: number;
  sort_order: number;
}

export interface SaveMoodInput {
  id?: string | null;
  date: LocalDate;
  face: MoodFace | null;
  text: string;
  photos: readonly MoodPhoto[];
  projects: readonly MoodProjectRef[];
}

function toEntity(row: MoodRow, photos: readonly MoodPhoto[], projects: readonly MoodProjectRef[]): MoodEntity {
  return {
    id: row.id,
    date: row.date,
    face: row.face,
    text: row.text,
    photos: [...photos],
    projects: [...projects],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** 批量查出照片与关联项目，避免 N+1 查询 */
function hydrate(rows: readonly MoodRow[]): MoodEntity[] {
  if (rows.length === 0) return [];
  const db = getDatabase();
  const placeholders = rows.map(() => '?').join(', ');
  const ids = rows.map((row) => row.id);

  const photos = db.getAllSync<PhotoRow>(
    `SELECT * FROM mood_photos WHERE mood_id IN (${placeholders}) ORDER BY mood_id, sort_order`,
    ids,
  );
  const photoMap = new Map<string, MoodPhoto[]>();
  for (const row of photos) {
    const list = photoMap.get(row.mood_id) ?? [];
    list.push({ id: row.id, fileName: row.file_name, width: row.width, height: row.height });
    photoMap.set(row.mood_id, list);
  }

  const projects = db.getAllSync<MoodProjectRow>(
    `SELECT * FROM mood_projects WHERE mood_id IN (${placeholders}) ORDER BY mood_id, sort_order`,
    ids,
  );
  const projectMap = new Map<string, MoodProjectRef[]>();
  for (const row of projects) {
    const list = projectMap.get(row.mood_id) ?? [];
    list.push({ projectId: row.project_id, projectNameSnapshot: row.project_name_snapshot });
    projectMap.set(row.mood_id, list);
  }

  return rows.map((row) => toEntity(row, photoMap.get(row.id) ?? [], projectMap.get(row.id) ?? []));
}

function byId(id: string): MoodEntity | null {
  const row = getDatabase().getFirstSync<MoodRow>('SELECT * FROM moods WHERE id = ?', [id]);
  return row ? hydrate([row])[0] : null;
}

export const moodRepo = {
  getById(id: string): MoodEntity | null {
    return byId(id);
  },

  reviewRows(from: string, to: string) {
    return getDatabase().getAllSync<Pick<MoodRow, 'id' | 'date' | 'face'>>(
      'SELECT id,date,face FROM moods WHERE date BETWEEN ? AND ? ORDER BY date',
      [from, to],
    );
  },
  recentThrough(date: LocalDate, limit: number): MoodEntity[] {
    return hydrate(
      getDatabase().getAllSync<MoodRow>('SELECT * FROM moods WHERE date <= ? ORDER BY date DESC LIMIT ?', [
        date,
        limit,
      ]),
    );
  },

  list(filter: { hasPhotos?: boolean } = {}): MoodEntity[] {
    const where = filter.hasPhotos ? 'WHERE EXISTS (SELECT 1 FROM mood_photos p WHERE p.mood_id = moods.id)' : '';
    return hydrate(getDatabase().getAllSync<MoodRow>(`SELECT * FROM moods ${where} ORDER BY date DESC`));
  },

  count(): number {
    return getDatabase().getFirstSync<{ n: number }>('SELECT COUNT(*) AS n FROM moods')?.n ?? 0;
  },

  listForProject(projectId: string): MoodEntity[] {
    return hydrate(
      getDatabase().getAllSync<MoodRow>(
        `SELECT m.* FROM moods m
         INNER JOIN mood_projects mp ON mp.mood_id = m.id
         WHERE mp.project_id = ?
         ORDER BY m.date DESC`,
        [projectId],
      ),
    );
  },

  getForDate(date: LocalDate): MoodEntity | null {
    const row = getDatabase().getFirstSync<MoodRow>('SELECT * FROM moods WHERE date = ?', [date]);
    return row ? hydrate([row])[0] : null;
  },

  hasForDate(date: LocalDate): boolean {
    return getDatabase().getFirstSync('SELECT 1 FROM moods WHERE date = ?', [date]) !== null;
  },

  /** 心情、关联项目与整组照片一个事务；传入已存在 id 时沿用原创建时间 */
  save(input: SaveMoodInput): MoodEntity | null {
    const db = getDatabase();
    const existing = input.id ? byId(input.id) : null;
    if (input.id != null && existing?.date !== input.date) return null;
    const id = existing?.id ?? newId();
    const now = clock.now();
    let written = false;
    db.withTransactionSync(() => {
      const result = existing
        ? db.runSync('UPDATE moods SET face = ?, text = ?, updated_at = ? WHERE id = ? AND date = ?', [
            input.face,
            input.text,
            now,
            id,
            input.date,
          ])
        : db.runSync(
            `INSERT INTO moods (id, date, face, text, created_at, updated_at)
             SELECT ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM moods WHERE date = ?)`,
            [id, input.date, input.face, input.text, now, now, input.date],
          );
      if (result.changes === 0) return;
      written = true;

      db.runSync('DELETE FROM mood_projects WHERE mood_id = ?', [id]);
      const seenProjects = new Set<string>();
      let projectOrder = 0;
      for (const project of input.projects) {
        if (seenProjects.has(project.projectId)) continue;
        seenProjects.add(project.projectId);
        db.runSync(
          'INSERT INTO mood_projects (mood_id, project_id, project_name_snapshot, sort_order) VALUES (?, ?, ?, ?)',
          [id, project.projectId, project.projectNameSnapshot, projectOrder++],
        );
      }

      // 备份或旧实现可能留下重复照片 id；替换整组时不能因主键冲突留下半组数据
      const current = existing?.photos.map((photo) => photo.id) ?? [];
      const obsolete = input.photos.filter((photo) => !current.includes(photo.id));
      for (const photo of obsolete) {
        db.runSync('DELETE FROM mood_photos WHERE id = ? AND mood_id <> ?', [photo.id, id]);
      }
      db.runSync('DELETE FROM mood_photos WHERE mood_id = ?', [id]);
      input.photos.forEach((photo, index) => {
        db.runSync(
          'INSERT INTO mood_photos (id, mood_id, file_name, width, height, sort_order) VALUES (?, ?, ?, ?, ?, ?)',
          [photo.id, id, photo.fileName, photo.width, photo.height, index],
        );
      });
    });
    if (!written) return null;
    const saved = byId(id);
    if (!saved) throw new Error('心情保存后读取失败');
    return saved;
  },

  /** 返回完整被删心情，供服务层清理对应媒体文件 */
  delete(id: string): MoodEntity | null {
    const mood = byId(id);
    if (!mood) return null;
    getDatabase().runSync('DELETE FROM moods WHERE id = ?', [id]);
    return mood;
  },
};
