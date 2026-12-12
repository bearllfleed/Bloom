/**
 * 心情编辑页路由：
 * - 按日新建或编辑：/mood/editor?date=2026-11-22
 * - 编辑：/mood/editor?date=2026-11-22&id=m1（仅传 id 时从心情记录反查日期）
 */
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo } from 'react';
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
  const editor = useMemo(() => moodService.resolveEditor(dateParam, moodId), [dateParam, moodId]);
  const valid = editor !== null;

  // 参数不完整（例如从链接进来）时直接返回，不渲染半截编辑页
  useEffect(() => {
    if (!valid) router.back();
  }, [router, valid]);

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      {editor ? <MoodEditor key={`${editor.date}|${editor.saved?.id ?? ''}`} {...editor} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
