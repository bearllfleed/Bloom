/**
 * 心情卡片与详情页共用的关联项目胶囊列表；已删除项目不可点击并附带提示后缀。
 */
import { Pressable, StyleSheet, View } from 'react-native';

import type { MoodProjectRef } from '@/domain/mood';
import { getProject } from '@/services/queries';
import { AppText } from '@/ui/components/AppText';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { radius, space } from '@/ui/tokens';

import { moodProjectLabel } from './heading';

const TAG_HEIGHT = 26;

export function MoodProjectTags({
  projects,
  liveProjectIds,
  centered = false,
  onPressProject,
}: {
  projects: readonly MoodProjectRef[];
  liveProjectIds?: ReadonlySet<string>;
  centered?: boolean;
  onPressProject?: (projectId: string) => void;
}) {
  const { colors } = useTheme();
  if (projects.length === 0) return null;
  return (
    <View style={[styles.wrap, centered && styles.centered]}>
      {projects.map((ref) => {
        const exists = liveProjectIds ? liveProjectIds.has(ref.projectId) : getProject(ref.projectId) !== null;
        const label = moodProjectLabel(ref.projectNameSnapshot, exists);
        const tag = (
          <View style={[styles.tag, { backgroundColor: exists ? colors.accentSoft : colors.weak }]}>
            <AppText variant="caption" tone={exists ? 'link' : 'muted'} numberOfLines={1}>
              {label}
            </AppText>
          </View>
        );
        if (!exists || !onPressProject) {
          return <View key={ref.projectId}>{tag}</View>;
        }
        return (
          <Pressable
            key={ref.projectId}
            accessibilityRole="button"
            hitSlop={4}
            onPress={() => onPressProject(ref.projectId)}
          >
            {tag}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  centered: { justifyContent: 'center' },
  tag: {
    height: TAG_HEIGHT,
    borderRadius: radius.pill(TAG_HEIGHT),
    paddingHorizontal: space.sm + 2,
    justifyContent: 'center',
  },
});
