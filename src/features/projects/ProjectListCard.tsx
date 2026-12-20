import { useRouter } from 'expo-router';
import { memo, useRef, type ComponentRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { formatMonthDay } from '@/domain/date';
import { projectsCopy } from '@/copy/project';
import { clock } from '@/platform/clock';
import { feedback } from '@/platform/feedback';
import { subtitleOf } from '@/features/today/TodayCard';
import type { DayItem, ProjectSummary } from '@/services/queries';
import { overlay, type MenuItem } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { Icon } from '@/ui/icons/Icon';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { SpotIllustration } from '@/ui/windowJournal/SpotIllustration';

import { deleteProject, pauseProject, resumeProject } from './projectActions';

export const ProjectListCard = memo(function ProjectListCard({
  summary,
  day,
}: {
  summary: ProjectSummary;
  day?: DayItem;
}) {
  const router = useRouter();
  const { colors } = useTheme();
  const anchor = useRef<ComponentRef<typeof View>>(null);
  const { project, status } = summary;
  const paused = status === 'paused';
  const graduated = status === 'graduated';
  const notStarted = status === 'notStarted';

  const openMenu = () => {
    const items: MenuItem[] = [
      { label: projectsCopy.edit, icon: 'edit', onPress: () => router.push(`/project/${project.id}/edit`) },
    ];
    if (status === 'active')
      items.push({ label: projectsCopy.pause, icon: 'moon', onPress: () => pauseProject(project) });
    if (paused) items.push({ label: projectsCopy.resume, icon: 'sun', onPress: () => resumeProject(project) });
    items.push({
      label: projectsCopy.delete,
      icon: 'trash',
      destructive: true,
      onPress: () => void deleteProject(project),
    });
    anchor.current?.measureInWindow((_x: number, y: number, _w: number, h: number) =>
      overlay.openMenu(items, y + h / 3),
    );
  };

  const label = notStarted
    ? projectsCopy.startsOn(formatMonthDay(project.startDate))
    : graduated
      ? formatMonthDay(project.graduatedOn ?? project.endDate ?? project.startDate) + ' 毕业'
      : paused
        ? '已暂停'
        : day
          ? day.state.dayCompleted && !day.state.period
            ? '已完成'
            : !day.state.period && !day.state.rule?.measure && day.state.target === 1
              ? '待完成'
              : subtitleOf(day, clock.today(), clock.today())
          : '今天休息';
  return (
    <View ref={anchor} collapsable={false} style={[styles.row, { borderBottomColor: colors.hairline }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[project.name, summary.ruleText, label].join('，')}
        onPress={() => router.push(`/project/${project.id}`)}
        onLongPress={() => {
          feedback.longPressMenu();
          openMenu();
        }}
        style={({ pressed }) => [styles.main, { opacity: pressed || paused ? 0.62 : 1 }]}
      >
        <SpotIllustration iconId={project.iconId} name={project.name} size={48} />
        <View style={{ flex: 1, gap: 4 }}>
          <AppText variant="title3">{project.name}</AppText>
          <AppText variant="caption" tone="secondary">
            {summary.ruleText}
          </AppText>
        </View>
        {paused ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={'恢复' + project.name}
            onPress={(event) => {
              event.stopPropagation();
              resumeProject(project);
            }}
            style={{ minWidth: 44, minHeight: 44, justifyContent: 'center' }}
          >
            <AppText variant="callout" tone="link">
              恢复
            </AppText>
          </Pressable>
        ) : (
          <AppText
            variant="callout"
            tone={day?.state.dayCompleted ? 'link' : 'secondary'}
            style={{ textAlign: 'right', maxWidth: '40%' }}
          >
            {label}
          </AppText>
        )}
      </Pressable>
      <Pressable
        style={styles.more}
        accessibilityRole="button"
        accessibilityLabel={'管理' + project.name}
        onPress={openMenu}
      >
        <Icon name="more" size={20} color={colors.textSecondary} />
      </Pressable>
    </View>
  );
});
const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 84, paddingVertical: 12 },
  more: { width: 44, height: 48, alignItems: 'center', justifyContent: 'center' },
});
