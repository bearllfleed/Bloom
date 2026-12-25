import { memo, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { historyCopy } from '@/copy/project';
import { formatMonthDay, weekdayLabel } from '@/domain/date';
import type { CheckinRecord, ProjectEntity } from '@/domain/types';
import { useT } from '@/i18n';
import type { HistoryDay } from '@/services/queries';
import { AppText } from '@/ui/components/AppText';
import { FadingHorizontalScroll } from '@/ui/components/FadingHorizontalScroll';
import { ProjectBadge } from '@/ui/components/ProjectBadge';
import { SwipeToDelete } from '@/ui/components/SwipeToDelete';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { JournalIcon } from '@/ui/windowJournal/NavIcons';

import { openRecordDetail } from './RecordDetailSheet';
import { deleteRecordWithUndo, recordSummary, recordTimeLabel } from './recordActions';
import { groupAmount, recordGroups } from './recordGroups';

export function RecordFilters({
  projects,
  filter,
  onChange,
  padding = 0,
}: {
  projects: readonly ProjectEntity[];
  filter: string | null;
  onChange: (id: string | null) => void;
  padding?: number;
}) {
  const { colors } = useTheme();
  if (!projects.length) return null;
  return (
    <FadingHorizontalScroll contentContainerStyle={[styles.filters, { paddingHorizontal: padding }]}>
      {[null, ...projects].map((project) => {
        const id = project?.id ?? null;
        const selected = id === filter;
        return (
          <Pressable
            key={id ?? 'all'}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            onPress={() => onChange(id)}
            style={styles.filterTouch}
          >
            <View style={[styles.filter, { backgroundColor: selected ? colors.primary : colors.accentSoft }]}>
              <AppText variant="label" numberOfLines={1} color={selected ? colors.onPrimary : colors.primary}>
                {project?.name ?? historyCopy.all}
              </AppText>
            </View>
          </Pressable>
        );
      })}
    </FadingHorizontalScroll>
  );
}

function RecordGroup({ records, project }: { records: CheckinRecord[]; project: ProjectEntity }) {
  const { colors } = useTheme();
  const { t } = useT('project');
  const [expanded, setExpanded] = useState(false);
  const many = records.length > 1;
  const illustration = <ProjectBadge iconId={project.iconId} name={project.name} colorId={project.colorId} size={48} />;
  return (
    <View style={[styles.group, { borderBottomColor: colors.hairline }]}>
      {many ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          onPress={() => setExpanded(!expanded)}
          style={({ pressed }) => [styles.row, pressed && styles.pressed]}
        >
          {illustration}
          <View style={styles.mid}>
            <AppText variant="title3" numberOfLines={2}>
              {project.name}
            </AppText>
            <AppText variant="caption" tone="secondary">
              {t('history.groupTotal', { amount: groupAmount(records, project) })}
            </AppText>
          </View>
          <AppText variant="callout" tone="link">
            {t('history.itemCount', { count: records.length })}
          </AppText>
          <View style={expanded && styles.up}>
            <JournalIcon name="down" size={16} color={colors.primary} />
          </View>
        </Pressable>
      ) : null}
      {!many || expanded
        ? records.map((record) => (
            <SwipeToDelete key={record.id} label={historyCopy.delete} onDelete={() => deleteRecordWithUndo(record.id)}>
              <Pressable
                accessibilityRole="button"
                accessibilityHint={
                  many ? t('history.viewDetailWithProject', { name: project.name }) : t('history.viewDetail')
                }
                onPress={() => openRecordDetail(record, project)}
                style={({ pressed }) => [
                  styles.row,
                  { backgroundColor: colors.background },
                  many && styles.nested,
                  pressed && styles.pressed,
                ]}
              >
                {many ? <View style={[styles.dot, { backgroundColor: colors.chartBar }]} /> : illustration}
                <View style={styles.mid}>
                  {!many ? (
                    <AppText variant="title3" numberOfLines={2}>
                      {project.name}
                    </AppText>
                  ) : null}
                  <AppText variant={many ? 'callout' : 'caption'} tone={many ? 'primary' : 'secondary'}>
                    {recordSummary(record, project)}
                  </AppText>
                  {record.note ? (
                    <AppText variant="caption" tone="secondary" numberOfLines={2}>
                      {record.note}
                    </AppText>
                  ) : null}
                </View>
                <AppText variant="label" align="right" tone="secondary" style={styles.time}>
                  {recordTimeLabel(record)}
                </AppText>
                <JournalIcon name="right" size={15} color={colors.textMuted} />
              </Pressable>
            </SwipeToDelete>
          ))
        : null}
    </View>
  );
}

export const RecordDay = memo(function RecordDay({
  day,
  projects,
  group = true,
}: {
  group?: boolean;
  day: HistoryDay;
  projects: ReadonlyMap<string, ProjectEntity>;
}) {
  const { colors } = useTheme();
  const { t } = useT('project');
  // 搜索结果逐条显示，避免把命中的备注藏进折叠行。
  const groups = useMemo(
    () => (group ? recordGroups(day.records) : day.records.map((record) => [record])),
    [day.records, group],
  );
  return (
    <View>
      <View style={styles.dateLine}>
        <AppText variant="title2">{formatMonthDay(day.date)}</AppText>
        <AppText variant="caption" tone="secondary">
          {weekdayLabel(day.date)}
        </AppText>
        <View style={[styles.line, { backgroundColor: colors.hairline }]} />
        <AppText variant="caption" tone="secondary">
          {t('history.itemCount', { count: day.records.length })}
        </AppText>
      </View>
      {groups.map((records) => {
        const first = records[0]!;
        const project = projects.get(first.projectId);
        return project ? <RecordGroup key={first.id} records={records} project={project} /> : null;
      })}
    </View>
  );
});

const styles = StyleSheet.create({
  filters: { gap: 8 },
  filterTouch: { minHeight: 48, justifyContent: 'center' },
  filter: { paddingHorizontal: 15, minHeight: 34, borderRadius: 18, justifyContent: 'center' },
  dateLine: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 6, paddingBottom: 8 },
  line: { height: StyleSheet.hairlineWidth, flex: 1 },
  group: { borderBottomWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 76, paddingVertical: 12 },
  mid: { flex: 1, gap: 4 },
  nested: { paddingLeft: 22, minHeight: 48, paddingVertical: 10 },
  dot: { height: 6, width: 6, borderRadius: 3, marginRight: 20 },
  time: { fontVariant: ['tabular-nums'], maxWidth: '32%' },
  up: { transform: [{ rotate: '180deg' }] },
  pressed: { opacity: 0.68 },
});
