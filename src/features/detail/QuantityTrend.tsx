/**
 * 项目详情 · 记录趋势柱状图（窗边日记手账版）：
 * - 素纸铺陈，不套白卡；周视图为 7 列带柔和底槽的圆角柱 + 底部星期刻度；
 * - 今日柱以暖柿橙（colors.petal）高亮，其余以苔绿（colors.chartBar）呈现，配目标参考虚线；
 * - 接入 GrowthBar 从底边错落生长，支持轻点任意计划柱查看当日记录。
 */
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import {
  addDays,
  addMonths,
  endOfMonth,
  formatMonthDay,
  startOfMonth,
  startOfWeek,
  weekdayChar,
  weekdayOf,
} from '@/domain/date';
import { formatValue } from '@/domain/quantity';
import type { Measurement, ProjectEntity } from '@/domain/types';
import { useLiveQuery } from '@/features/common/useLiveQuery';
import { useT } from '@/i18n';
import { clock } from '@/platform/clock';
import { getQuantityTrend } from '@/services/queries';
import { usePrefs } from '@/stores/prefsStore';
import { AppText } from '@/ui/components/AppText';
import { GrowthBar } from '@/ui/components/GrowthBar';
import { SegmentedControl } from '@/ui/components/SegmentedControl';
import { Icon } from '@/ui/icons/Icon';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { space } from '@/ui/tokens';

import { openDayRecords } from './DayRecordsSheet';

const CHART_HEIGHT = 96;

export function QuantityTrend({ project, measure }: { project: ProjectEntity; measure: Measurement }) {
  const { t } = useT('project');
  const weekStart = usePrefs((state) => state.weekStart);
  const today = clock.today();
  const [mode, setMode] = useState<'week' | 'month'>('week');
  const [offset, setOffset] = useState(0);
  const from =
    mode === 'week' ? addDays(startOfWeek(today, weekStart), offset * 7) : startOfMonth(addMonths(today, offset));
  const to = mode === 'week' ? addDays(from, 6) : endOfMonth(from);
  const points = useLiveQuery(
    () => getQuantityTrend(project, from, to),
    [project, from, to],
    ['checkins', 'projects', 'clock'],
  );
  const { colors } = useTheme();
  const goalSample = points.find((point) => point.goal !== null)?.goal ?? null;
  const highest = Math.max(1, ...points.map((point) => Math.max(point.total, point.goal ?? 0)));
  const total = points.reduce((sum, point) => sum + point.total, 0);
  const completed = points.filter((point) => point.planned && point.goal !== null && point.total >= point.goal).length;
  const isWeek = mode === 'week';
  const goalLineBottom =
    goalSample !== null && goalSample > 0 ? Math.round((goalSample / highest) * (CHART_HEIGHT - 8)) : null;

  return (
    <View style={styles.root}>
      {/* 顶部控制：周/月切换 + 翻期 */}
      <View style={styles.toolbar}>
        <View style={styles.segmentWrap}>
          <SegmentedControl
            value={mode}
            options={[
              { value: 'week', label: t('trend.week') },
              { value: 'month', label: t('trend.month') },
            ]}
            onChange={(next) => {
              setMode(next);
              setOffset(0);
            }}
          />
        </View>
        <View style={styles.periodNav}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('trend.prevPeriod')}
            hitSlop={10}
            onPress={() => setOffset(offset - 1)}
            style={({ pressed }) => [styles.navBtn, pressed && styles.pressed]}
          >
            <Icon name="chevron-left" size={18} color={colors.textSecondary} />
          </Pressable>
          <AppText variant="caption" tone="secondary" style={styles.rangeText}>
            {formatMonthDay(from)}–{formatMonthDay(to)}
          </AppText>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('trend.nextPeriod')}
            disabled={offset === 0}
            hitSlop={10}
            onPress={() => setOffset(offset + 1)}
            style={({ pressed }) => [styles.navBtn, offset === 0 && styles.disabledNav, pressed && styles.pressed]}
          >
            <Icon name="chevron-right" size={18} color={colors.textSecondary} />
          </Pressable>
        </View>
      </View>

      {/* 统计摘要 + 目标标尺 */}
      <View style={styles.summaryRow}>
        <AppText variant="callout" color={colors.text} style={styles.summaryText}>
          {t('trend.total', { value: formatValue(total, measure), unit: project.unit })}
          {goalSample !== null ? t('trend.metDays', { count: completed }) : ''}
        </AppText>
        {goalSample !== null ? (
          <AppText variant="micro" tone="muted" style={styles.tabular}>
            {t('trend.goal', { value: formatValue(goalSample, measure) })}
          </AppText>
        ) : null}
      </View>

      {points.some((point) => point.planned) ? (
        <View style={styles.chartBlock}>
          <View style={[styles.chartArea, { height: CHART_HEIGHT }]}>
            {goalLineBottom !== null ? (
              <View
                pointerEvents="none"
                style={[
                  styles.goalLine,
                  {
                    bottom: goalLineBottom,
                    borderTopColor: colors.hairline,
                  },
                ]}
              />
            ) : null}

            <View style={[styles.barsRow, isWeek ? styles.barsWeek : styles.barsMonth]}>
              {points.map((point, index) => {
                const isToday = point.date === today;
                const fillRatio = point.total > 0 ? Math.min(1, point.total / highest) : 0;
                const barHeight = point.total > 0 ? Math.max(8, Math.round(fillRatio * (CHART_HEIGHT - 8))) : 0;
                const barColor = isToday ? colors.petal : colors.chartBar;

                return (
                  <Pressable
                    key={point.date}
                    disabled={!point.planned}
                    accessibilityRole="button"
                    accessibilityLabel={`${formatMonthDay(point.date)} ${formatValue(point.total, measure)} ${project.unit}`}
                    onPress={() => openDayRecords(project.id, point.date)}
                    style={[styles.barCol, isWeek && styles.barColWeek]}
                  >
                    <View
                      style={[
                        styles.barTrack,
                        isWeek ? styles.barTrackWeek : styles.barTrackMonth,
                        { backgroundColor: point.planned ? colors.sunken : 'transparent' },
                      ]}
                    >
                      {point.planned && barHeight > 0 ? (
                        <GrowthBar
                          axis="y"
                          index={isWeek ? index : Math.min(index, 5)}
                          playKey={`detail-trend:${project.id}:${mode}:${from}`}
                          style={[
                            styles.barFill,
                            {
                              height: barHeight,
                              borderRadius: isWeek ? 7 : 3,
                              backgroundColor: barColor,
                            },
                          ]}
                        />
                      ) : null}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {isWeek ? (
            <View style={styles.weekLabels}>
              {points.map((point) => {
                const isToday = point.date === today;
                return (
                  <View key={point.date} style={styles.weekLabelCell}>
                    <AppText
                      variant="micro"
                      color={isToday ? colors.emphasis : colors.textMuted}
                      style={isToday ? styles.todayLabel : undefined}
                    >
                      {weekdayChar(weekdayOf(point.date))}
                    </AppText>
                  </View>
                );
              })}
            </View>
          ) : (
            <View style={styles.monthTicks}>
              <AppText variant="micro" tone="muted">
                {t('trend.dayTick', { day: 1 })}
              </AppText>
              <AppText variant="micro" tone="muted">
                {t('trend.dayTick', { day: 15 })}
              </AppText>
              <AppText variant="micro" tone="muted">
                {t('trend.dayTick', { day: points.length })}
              </AppText>
            </View>
          )}
        </View>
      ) : (
        <AppText variant="callout" tone="secondary" style={styles.emptyText}>
          {t('trend.empty')}
        </AppText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 12 },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  segmentWrap: { width: 112 },
  periodNav: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  navBtn: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabledNav: { opacity: 0.3 },
  rangeText: { fontVariant: ['tabular-nums'] },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 8,
  },
  summaryText: { fontVariant: ['tabular-nums'], fontWeight: '500' },
  tabular: { fontVariant: ['tabular-nums'] },
  chartBlock: { gap: 8, paddingTop: 4 },
  chartArea: {
    position: 'relative',
    justifyContent: 'flex-end',
  },
  goalLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    borderTopWidth: 1,
    borderStyle: 'dashed',
  },
  barsRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  barsWeek: { gap: 8 },
  barsMonth: { gap: 2 },
  barCol: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  barColWeek: {
    paddingHorizontal: 2,
  },
  barTrack: {
    height: '100%',
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  barTrackWeek: {
    width: '100%',
    maxWidth: 26,
    borderRadius: 7,
  },
  barTrackMonth: {
    width: '100%',
    borderRadius: 3,
  },
  barFill: {
    width: '100%',
  },
  weekLabels: {
    flexDirection: 'row',
    gap: 8,
  },
  weekLabelCell: {
    flex: 1,
    alignItems: 'center',
  },
  todayLabel: { fontWeight: '700' },
  monthTicks: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  emptyText: { paddingVertical: space.md },
  pressed: { opacity: 0.65 },
});
