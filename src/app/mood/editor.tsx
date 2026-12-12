/**
 * 心情编辑页路由：
 * - 新建：/mood/editor?date=2026-11-22
 * - 编辑：/mood/editor?date=2026-11-22&id=m1（仅传 id 时从心情记录反查日期）
 */
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';

import type { LocalDate } from '@/domain/types';
import { MoodEditor } from '@/features/mood';
import { moodService } from '@/services/moodService';
import { useTheme } from '@/ui/theme/ThemeProvider';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export default function MoodEditorScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ date?: string; id?: string }>();
  const moodId = typeof params.id === 'string' && params.id.length > 0 ? params.id : null;
  const dateParam =
    typeof params.date === 'string' && DATE_PATTERN.test(params.date) ? (params.date as LocalDate) : null;
  const resolvedDate = dateParam ?? (moodId ? (moodService.getById(moodId)?.date ?? null) : null);
  const valid = resolvedDate !== null;

  // 参数不完整（例如从链接进来）时直接返回，不渲染半截编辑页
  useEffect(() => {
    if (!valid) router.back();
  }, [router, valid]);

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      {resolvedDate ? <MoodEditor key={`${resolvedDate}|${moodId ?? ''}`} date={resolvedDate} moodId={moodId} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
