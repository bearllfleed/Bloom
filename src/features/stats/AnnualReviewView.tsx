import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, FlatList, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { moodCopy } from '@/copy/phase3';
import { formatMonthDay } from '@/domain/date';
import { MOOD_FACES } from '@/domain/mood';
import { formatValue } from '@/domain/quantity';
import { useLiveQuery } from '@/features/common/useLiveQuery';
import { openDayRecords } from '@/features/detail/DayRecordsSheet';
import { MoodFaceIcon } from '@/features/mood/MoodFace';
import { readMoodPath } from '@/features/mood/links';
import { getAnnualReview, getAnnualReviewYears } from '@/services/annualReviewQuery';
import { overlay } from '@/stores/overlayQueue';
import { usePrefs } from '@/stores/prefsStore';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { CountUpText } from '@/ui/components/CountUpText';
import { DotPaper } from '@/ui/components/DotPaper';
import { SheetTitle } from '@/ui/components/SheetTitle';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { JournalIcon } from '@/ui/windowJournal/NavIcons';
import { Icon } from '@/ui/icons/Icon';
import { SpotIllustration } from '@/ui/windowJournal/SpotIllustration';
import { TopBar } from '@/ui/components/TopBar';
import { inset, space } from '@/ui/tokens';

import { openDay } from './DayList';
import { AnnualReviewSharePreview } from './AnnualReviewSharePreview';
import { leaveAnnualReview } from './annualReviewNavigation';

const rateUnits = ['day', 'week', 'month'] as const;

function duration(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const rest = seconds % 60;
  return (
    [hours && hours + ' 小时', minutes && minutes + ' 分', rest && rest + ' 秒'].filter(Boolean).join(' ') || '0 秒'
  );
}

function showDays(
  title: string,
  dates: readonly string[],
  labels?: ReadonlyMap<string, string>,
  open: (date: string) => void = openDay,
) {
  let selected: string | undefined;
  overlay.openSheet(
    (close) => (
      <FlatList
        showsVerticalScrollIndicator={false}
        data={dates}
        keyExtractor={(date) => date}
        ListHeaderComponent={<SheetTitle title={title} />}
        contentContainerStyle={styles.list}
        renderItem={({ item: date }) => (
          <CandyButton
            variant="secondary"
            size="md"
            label={labels?.get(date) ?? formatMonthDay(date)}
            onPress={() => {
              selected = date;
              close();
            }}
          />
        )}
      />
    ),
    {
      onClosed: () => {
        if (selected) open(selected);
      },
    },
  );
}

function sharePreview(report: ReturnType<typeof getAnnualReview>, year: number) {
  overlay.openSheet((close) => (
    <AnnualReviewSharePreview
      year={year}
      days={report.shareDays}
      perfectDays={report.sharePerfectDays}
      excludesHealth={report.shareExcludesHealth}
      onClose={close}
    />
  ));
}

type Report = ReturnType<typeof getAnnualReview>;
const periodLabels = { day: '天', week: '周', month: '个月' };
const currentLabels = { day: '今天', week: '本周', month: '本月' };

function ProjectSummary({ item, onPress }: { item: Report['projects'][number]; onPress: () => void }) {
  const { colors } = useTheme();
  const { project, rates, current, total } = item;
  const measure = project.ruleVersions[0]?.rule.measure;
  const amount =
    measure?.mode === 'duration'
      ? duration(total)
      : (measure ? formatValue(total, measure) : total) + ' ' + (measure ? project.unit : '次');
  const periods = rateUnits.filter((unit) => rates[unit].planned > 0);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint="查看项目明细"
      onPress={onPress}
      style={({ pressed }) => [styles.project, { borderBottomColor: colors.hairline }, pressed && styles.pressed]}
    >
      <SpotIllustration iconId={project.iconId} name={project.name} size={48} />
      <View style={styles.body}>
        <View style={styles.projectTitle}>
          <AppText variant="title3" style={styles.name}>
            {project.name}
          </AppText>
          <AppText variant="callout" tone="link" style={[styles.number, styles.name]}>
            {amount}
          </AppText>
        </View>
        {periods.map((unit) => {
          const { done, planned } = rates[unit];
          const percent = Math.round((done / planned) * 100);
          return (
            <View key={unit} style={styles.progress}>
              <View style={styles.rateLine}>
                <AppText variant="caption" tone="secondary">
                  达标 {done} / {planned} {periodLabels[unit]}
                </AppText>
                <AppText variant="caption" tone="secondary" style={styles.number}>
                  {percent}%
                </AppText>
              </View>
              <View style={[styles.track, { backgroundColor: colors.hairline }]}>
                <View style={[styles.fill, { backgroundColor: colors.primary, width: `${percent}%` }]} />
              </View>
            </View>
          );
        })}
        {current.map(({ unit, met }) => (
          <AppText key={unit} variant="caption" tone="secondary">
            {currentLabels[unit]}
            {met ? '已达标' : '进行中'}
          </AppText>
        ))}
        {!periods.length && !current.length ? (
          <AppText variant="caption" tone="secondary">
            暂无计划
          </AppText>
        ) : null}
      </View>
      <JournalIcon name="right" size={16} color={colors.textSecondary} />
    </Pressable>
  );
}

function showMoodDays(title: string, moods: Report['moods'], router: ReturnType<typeof useRouter>) {
  const ids = new Map(moods.map((m) => [m.date, m.id]));
  showDays(title, Array.from(ids.keys()).reverse(), undefined, (date) => {
    const id = ids.get(date);
    if (id) router.push(readMoodPath(id));
  });
}

function YearMoods({ report }: { report: Report }) {
  const router = useRouter();
  const { colors } = useTheme();
  const { distribution, moods } = report;
  const faces = MOOD_FACES.filter((face) => distribution.counts[face] > 0);
  return (
    <View>
      <View style={styles.section}>
        <AppText variant="title2">这一年的心情</AppText>
        <AppText variant="caption" tone="secondary">
          共 {moods.length} 篇
        </AppText>
      </View>
      {faces.length ? (
        <View style={styles.faces}>
          {faces.map((face) => {
            const label = moodCopy.faces[face];
            const count = distribution.counts[face];
            const percent = Math.round((count / distribution.scored) * 100);
            return (
              <Pressable
                key={face}
                accessibilityRole="button"
                accessibilityHint="查看对应日期"
                onPress={() =>
                  showMoodDays(
                    label + ' · 占已选表情的 ' + percent + '%',
                    moods.filter((m) => m.face === face),
                    router,
                  )
                }
                style={({ pressed }) => [styles.face, pressed && styles.pressed]}
              >
                <MoodFaceIcon face={face} size={50} />
                <AppText variant="label">{label}</AppText>
                <AppText variant="caption" color={colors.primary}>
                  {count} 天
                </AppText>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      {distribution.unscored ? (
        <Pressable
          accessibilityRole="button"
          style={styles.unscored}
          onPress={() =>
            showMoodDays(
              '未选表情',
              moods.filter((m) => !m.face),
              router,
            )
          }
        >
          <AppText variant="caption" tone="secondary">
            {faces.length ? '另有' : ''}
            {distribution.unscored} 篇未选表情
          </AppText>
          <JournalIcon name="right" size={15} color={colors.textSecondary} />
        </Pressable>
      ) : null}
    </View>
  );
}

export function AnnualReviewView({ initialYear }: { initialYear?: string }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const weekStart = usePrefs((state) => state.weekStart);
  const years = useLiveQuery(getAnnualReviewYears, [], ['projects', 'moods', 'checkins', 'clock']);
  const [picked, setPicked] = useState(Number(initialYear));
  const year = Number.isInteger(picked) ? Math.max(years.min, Math.min(years.max, picked)) : years.max;
  const report = useLiveQuery(
    () => getAnnualReview(year),
    [year, weekStart],
    ['projects', 'checkins', 'moods', 'clock'],
  );
  const { colors } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 360 || fontScale > 1.15;
  const recorded = report.recordDates.length;
  const hasContent = recorded > 0 || report.moods.length > 0;
  const showYears = years.max > years.min;
  const showFocus = () =>
    showDays(
      '专注日期',
      report.focus.map((day) => day.date),
      new Map(report.focus.map((day) => [day.date, formatMonthDay(day.date) + ' · ' + duration(day.seconds)])),
    );
  return (
    <DotPaper>
      <TopBar
        plain
        title="年度回顾"
        onBack={() => leaveAnnualReview(router)}
        right={
          recorded ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="预览分享图片"
              style={styles.action}
              onPress={() => sharePreview(report, year)}
            >
              <AppText variant="callout" tone="link">
                分享
              </AppText>
            </Pressable>
          ) : null
        }
      />
      <ScrollView
        key={year}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.content,
          { paddingHorizontal: width < 360 ? inset.compactPage : inset.page, paddingBottom: space.xl + insets.bottom },
        ]}
      >
        {showYears ? (
          <View style={styles.year}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="上一年"
              disabled={year <= years.min}
              accessibilityState={{ disabled: year <= years.min }}
              onPress={() => setPicked(year - 1)}
              style={[styles.action, year <= years.min && styles.disabled]}
            >
              <Icon name="chevron-left" size={20} />
            </Pressable>
            <AppText variant="title2">{year} 年</AppText>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="下一年"
              disabled={year >= years.max}
              accessibilityState={{ disabled: year >= years.max }}
              onPress={() => setPicked(year + 1)}
              style={[styles.action, year >= years.max && styles.disabled]}
            >
              <Icon name="chevron-right" size={20} />
            </Pressable>
          </View>
        ) : null}
        {hasContent ? (
          <View style={[styles.cover, { backgroundColor: colors.accentSoft }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityHint="查看记录日期"
              onPress={() =>
                recorded ? showDays('打卡日期', report.recordDates) : showMoodDays('心情日期', report.moods, router)
              }
              style={({ pressed }) => [styles.hero, pressed && styles.pressed]}
            >
              <View style={styles.body}>
                <AppText variant="label" tone="secondary">
                  {showYears ? '' : year + ' 年 · '}
                  {year === years.max ? '截至 ' + formatMonthDay(report.to) : '全年'}
                </AppText>
                <View style={styles.metric}>
                  <CountUpText
                    key={year}
                    value={recorded || report.moods.length}
                    playKey={'annual-record-' + year}
                    variant="numberXL"
                    color={colors.primary}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    style={[styles.digits, compact && styles.smallDigits]}
                  />
                  <AppText variant="title3">天</AppText>
                </View>
                <View style={styles.link}>
                  <AppText variant="callout" tone="link">
                    {recorded ? '有打卡记录' : '写下了心情'}
                  </AppText>
                  <JournalIcon name="right" size={15} color={colors.primary} />
                </View>
              </View>
              <SpotIllustration spot="diary" size={compact ? 96 : 148} />
            </Pressable>
            {report.perfectDates.length || report.focusSeconds ? (
              <View style={[styles.highlights, { borderTopColor: colors.background }]}>
                {report.perfectDates.length ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => showDays('完美日', report.perfectDates)}
                    style={styles.highlight}
                  >
                    <AppText variant="caption" tone="secondary">
                      完美日
                    </AppText>
                    <View style={styles.link}>
                      <AppText variant="title3" style={styles.name}>
                        {report.perfectDates.length} 天
                      </AppText>
                      <JournalIcon name="right" size={15} color={colors.primary} />
                    </View>
                  </Pressable>
                ) : null}
                {report.focusSeconds ? (
                  <Pressable accessibilityRole="button" onPress={showFocus} style={styles.highlight}>
                    <AppText variant="caption" tone="secondary">
                      累计专注
                    </AppText>
                    <View style={styles.link}>
                      <AppText variant="title3" style={styles.name}>
                        {duration(report.focusSeconds)}
                      </AppText>
                      <JournalIcon name="right" size={15} color={colors.primary} />
                    </View>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
          </View>
        ) : (
          <View style={styles.empty}>
            <SpotIllustration spot="diary" size={190} />
            <AppText variant="title3">{year} 年还没有记录</AppText>
            {showYears ? (
              <AppText variant="callout" tone="secondary">
                可以切换年份查看
              </AppText>
            ) : null}
          </View>
        )}
        {report.projects.length ? (
          <View>
            <View style={styles.section}>
              <AppText variant="title2">项目达标情况</AppText>
              <Pressable
                accessibilityRole="button"
                style={styles.action}
                onPress={() =>
                  overlay.openSheet(() => (
                    <SheetTitle
                      title="如何统计"
                      subtitle="累计量按打卡归属日计算。按天计划中，今天达标后才计入。周、月计划只统计已结束的周期，跨年的周期计入结束日所在年份。"
                    />
                  ))
                }
              >
                <AppText variant="caption" tone="link">
                  如何统计
                </AppText>
              </Pressable>
            </View>
            {report.projects.map((item) => (
              <ProjectSummary
                key={item.project.id}
                item={item}
                onPress={() =>
                  item.dates.length
                    ? showDays(item.project.name + ' · ' + year + ' 年记录', item.dates, undefined, (date) =>
                        openDayRecords(item.project.id, date),
                      )
                    : router.push(`/project/${item.project.id}`)
                }
              />
            ))}
          </View>
        ) : null}
        {report.moods.length ? <YearMoods report={report} /> : null}
      </ScrollView>
    </DotPaper>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: 8 },
  list: { gap: space.sm },
  action: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  year: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  disabled: { opacity: 0.28 },
  cover: { borderRadius: 20, paddingHorizontal: 18, paddingBottom: 16 },
  hero: { flexDirection: 'row', alignItems: 'center', paddingTop: 8, minHeight: 151 },
  metric: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  digits: { flexShrink: 1, fontFamily: 'Georgia', fontSize: 54, lineHeight: 62 },
  smallDigits: { fontSize: 40, lineHeight: 48 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  highlights: { flexDirection: 'row', gap: 16, borderTopWidth: 1, paddingTop: 14 },
  highlight: { flex: 1, gap: 5, minHeight: 48 },
  section: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 18,
    minHeight: 48,
  },
  project: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  body: { flex: 1, gap: 5 },
  projectTitle: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  name: { flexShrink: 1 },
  progress: { gap: 6 },
  rateLine: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 4 },
  number: { fontVariant: ['tabular-nums'] },
  track: { height: 5, borderRadius: 4 },
  fill: { height: 5, borderRadius: 4 },
  faces: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 16, paddingTop: 8 },
  unscored: { flexDirection: 'row', gap: 4, minHeight: 48, alignItems: 'center', marginTop: 8 },
  face: { width: '20%', alignItems: 'center', gap: 5 },
  empty: { alignItems: 'center', gap: 10, marginTop: 60 },
  pressed: { opacity: 0.65 },
});
