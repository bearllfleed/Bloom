/**
 * 心情入口的跳转路径：今日页、完美日、手账、详情与统计共用，
 * 免得每处各写一遍 typedRoutes 参数。入口只负责跳转，不做任何保存。
 */
import type { LocalDate } from '@/domain/types';

/** 按日记录或编辑心情，传 moodId 可指定历史记录 */
export function writeMoodPath(date: LocalDate, moodId?: string | null) {
  return {
    pathname: '/mood/editor' as const,
    params: moodId ? { date, id: moodId } : { date },
  };
}

/** 打开一篇已有心情的详情 */
export function readMoodPath(id: string) {
  return { pathname: '/mood/[id]' as const, params: { id } };
}
