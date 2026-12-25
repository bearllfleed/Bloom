import { useMemo, useState } from 'react';
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import {
  addDays,
  addMonths,
  eachDay,
  endOfMonth,
  formatMonthDay,
  formatYearMonth,
  startOfMonth,
  startOfWeek,
} from '@/domain/date';
import { MOOD_FACES, type MoodFace } from '@/domain/mood';
import { moodComparison, moodDistribution } from '@/domain/mood/review';
import { periodTypeOf, ruleOn } from '@/domain/rule';
import { moodService } from '@/services/moodService';
import { moodCopy } from '@/copy/phase3';
import { useLiveQuery } from '@/features/common/useLiveQuery';
import { useT } from '@/i18n';
import { clock } from '@/platform/clock';
import { getQuantityTrend, listProjects } from '@/services/queries';
import { usePrefs } from '@/stores/prefsStore';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { FadingHorizontalScroll } from '@/ui/components/FadingHorizontalScroll';
import { HeatGrid } from '@/ui/components/HeatGrid';
import { SegmentedControl } from '@/ui/components/SegmentedControl';
import { StickerCard } from '@/ui/components/StickerCard';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { MoodFaceIcon } from './MoodFace';
import { readMoodPath, writeMoodPath } from './links';
const palette = ['#ECB65D', '#EA8E9D', '#78AFD2', '#A88BCF', '#67938A'];
export function MoodReview() {
  const { t } = useT('mood');
  const router = useRouter();
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const today = clock.today();
  const weekStart = usePrefs((state) => state.weekStart);
  const [date, setDate] = useState(today);
  const [range, setRange] = useState<'week' | 'month'>('week');
  const [filter, setFilter] = useState<MoodFace | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const year = date.slice(0, 4);
  const month = startOfMonth(date);
  const monthEnd = endOfMonth(date);
  const from = range === 'week' ? startOfWeek(date, weekStart) : month;
  const to = range === 'week' ? addDays(from, 6) : monthEnd;
  const rows = useLiveQuery(
    () =>
      moodService.reviewRows(
        from < year + '-01-01' ? from : year + '-01-01',
        to > year + '-12-31' ? to : year + '-12-31',
      ),
    [year, from, to],
    ['moods'],
  );
  const byDate = useMemo(() => new Map(rows.map((row) => [row.date, row])), [rows]);
  const current = useMemo(
    () => rows.filter((row) => row.date >= from && row.date <= to && row.date <= today),
    [rows, from, to, today],
  );
  const distribution = useMemo(() => moodDistribution(current), [current]);
  const projects = useLiveQuery(listProjects, [], ['projects']);
  const daily = useMemo(
    () => projects.filter((project) => periodTypeOf(ruleOn(project.ruleVersions, today)) === 'day'),
    [projects, today],
  );
  const project = daily.find((item) => item.id === projectId);
  const comparison = useLiveQuery(
    () =>
      project
        ? moodComparison(
            current,
            new Map(
              getQuantityTrend(project, from, to)
                .filter((point) => point.planned && point.goal !== null)
                .map((point) => [point.date, point.total >= point.goal!]),
            ),
          )
        : null,
    [project, from, to, current],
    ['projects', 'moods', 'checkins', 'clock'],
  );
  const cells = useMemo(() => eachDay(startOfWeek(month, weekStart), monthEnd), [month, weekStart, monthEnd]);
  const yearly = useMemo(() => {
    const entries = eachDay(year + '-01-01', year + '-12-31');
    return Array.from({ length: 7 }, (_, row) =>
      entries
        .filter((_, index) => index % 7 === row)
        .map((day) => {
          const entry = byDate.get(day);
          return { level: day > today ? null : !entry ? 0 : !entry.face ? 1 : MOOD_FACES.indexOf(entry.face) + 2 };
        }),
    );
  }, [year, byDate, today]);
  const size = Math.max(3, Math.floor((width - 78) / 53) - 1);
  function open(day: string) {
    const row = byDate.get(day);
    setDate(day);
    if (row) router.push(readMoodPath(row.id));
    else if (day <= today) router.push(writeMoodPath(day));
  }
  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 48 }}
    >
      <StickerCard>
        <View style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <CandyButton
              size="sm"
              variant="text"
              label={t('review.prevMonth')}
              onPress={() => {
                setDate(addMonths(month, -1));
                setFilter(null);
              }}
            />
            <AppText variant="title3">{formatYearMonth(date)}</AppText>
            <CandyButton
              size="sm"
              variant="text"
              disabled={month >= startOfMonth(today)}
              label={t('review.nextMonth')}
              onPress={() => {
                setDate(addMonths(month, 1));
                setFilter(null);
              }}
            />
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {cells.map((day) => {
              const row = byDate.get(day);
              const dayLabel = formatMonthDay(day);
              return (
                <Pressable
                  key={day}
                  disabled={day > today || day < month}
                  accessibilityRole="button"
                  accessibilityLabel={
                    row?.face
                      ? t('review.dayFaceA11y', { date: dayLabel, face: moodCopy.faces[row.face] })
                      : row
                        ? t('review.dayLoggedA11y', { date: dayLabel })
                        : dayLabel
                  }
                  onPress={() => open(day)}
                  style={{
                    width: '14.28%',
                    height: 46,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: day === date ? colors.accentSoft : undefined,
                    borderRadius: 10,
                  }}
                >
                  <AppText variant="micro" tone={day < month || day > today ? 'muted' : 'primary'}>
                    {Number(day.slice(-2))}
                  </AppText>
                  {row?.face ? (
                    <MoodFaceIcon face={row.face} size={18} />
                  ) : row ? (
                    <AppText variant="micro" tone="link">
                      ○
                    </AppText>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        </View>
      </StickerCard>
      <StickerCard>
        <View style={{ gap: 10 }}>
          <AppText variant="title3">{t('review.trendTitle')}</AppText>
          <SegmentedControl
            value={range}
            options={[
              { value: 'week', label: t('review.rangeWeek') },
              { value: 'month', label: t('review.rangeMonth') },
            ]}
            onChange={(next) => {
              setRange(next);
              setFilter(null);
            }}
          />
          <AppText variant="caption">
            {t('review.distributionSummary', {
              from: formatMonthDay(from),
              to: formatMonthDay(to),
              scored: t('review.dayCount', { count: distribution.scored }),
              unscored: t('review.dayCount', { count: distribution.unscored }),
            })}
          </AppText>
          {current.length ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {current.map((row) => (
                <Pressable
                  key={row.id}
                  accessibilityRole="button"
                  accessibilityLabel={formatMonthDay(row.date)}
                  onPress={() => open(row.date)}
                  style={{ alignItems: 'center', minWidth: 30 }}
                >
                  {row.face ? <MoodFaceIcon face={row.face} size={22} /> : <AppText>○</AppText>}
                  <AppText variant="micro">{t('review.dayOfMonth', { day: Number(row.date.slice(-2)) })}</AppText>
                </Pressable>
              ))}
            </View>
          ) : (
            <CandyButton
              size="sm"
              variant="secondary"
              label={t('review.emptyAction')}
              onPress={() => router.push(writeMoodPath(date))}
            />
          )}
          {MOOD_FACES.filter((face) => distribution.counts[face] > 0).map((face) => (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: filter === face }}
              key={face}
              onPress={() => setFilter(filter === face ? null : face)}
              style={{ flexDirection: 'row', gap: 8, alignItems: 'center', paddingVertical: 4 }}
            >
              <MoodFaceIcon face={face} size={24} />
              <AppText>
                {t('review.faceBreakdown', {
                  face: moodCopy.faces[face],
                  days: t('review.dayCount', { count: distribution.counts[face] }),
                  percent: Math.round((100 * distribution.counts[face]) / distribution.scored),
                })}
              </AppText>
            </Pressable>
          ))}
          {filter
            ? current
                .filter((row) => row.face === filter)
                .map((row) => (
                  <CandyButton
                    key={row.id}
                    size="sm"
                    variant="text"
                    label={t('review.viewDate', { date: formatMonthDay(row.date) })}
                    onPress={() => open(row.date)}
                  />
                ))
            : null}
        </View>
      </StickerCard>
      <StickerCard>
        <View style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <CandyButton
              size="sm"
              variant="text"
              label={t('review.prevYear')}
              onPress={() => setDate(Number(year) - 1 + '-01-01')}
            />
            <AppText variant="title3">{t('review.yearlyTitle', { year })}</AppText>
            <CandyButton
              size="sm"
              variant="text"
              label={t('review.nextYear')}
              disabled={year >= today.slice(0, 4)}
              onPress={() => setDate(Number(year) + 1 + '-01-01')}
            />
          </View>
          <HeatGrid rows={yearly} palette={[colors.weak, colors.textMuted, ...palette]} cell={size} gapX={1} gapY={1} />
          <AppText variant="caption" tone="secondary">
            {t('review.yearlyLegend')}
          </AppText>
        </View>
      </StickerCard>
      {daily.length ? (
        <StickerCard>
          <View style={{ gap: 10 }}>
            <AppText variant="title3">{t('review.habitCorrelationTitle')}</AppText>
            <FadingHorizontalScroll contentContainerStyle={{ gap: 6 }}>
              {daily.map((item) => (
                <CandyButton
                  key={item.id}
                  label={item.name}
                  size="sm"
                  variant={projectId === item.id ? 'primary' : 'secondary'}
                  onPress={() => setProjectId(item.id)}
                />
              ))}
            </FadingHorizontalScroll>
            {comparison ? (
              <AppText variant="caption" tone="secondary">
                {t(comparison.enough ? 'review.comparisonEnough' : 'review.comparisonInsufficient', {
                  done: t('review.dayCount', { count: comparison.done.scored }),
                  missed: t('review.dayCount', { count: comparison.missed.scored }),
                })}
              </AppText>
            ) : null}
            {comparison?.enough
              ? MOOD_FACES.map((face) => (
                  <AppText variant="caption" key={face}>
                    {t('review.comparisonRow', {
                      face: moodCopy.faces[face],
                      donePercent: Math.round((100 * comparison.done.counts[face]) / comparison.done.scored),
                      missedPercent: Math.round((100 * comparison.missed.counts[face]) / comparison.missed.scored),
                    })}
                  </AppText>
                ))
              : null}
          </View>
        </StickerCard>
      ) : null}
    </ScrollView>
  );
}
