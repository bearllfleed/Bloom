import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, FlatList, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { moodCopy } from '@/copy/phase3';
import { formatMonthDay } from '@/domain/date';
import { MOOD_FACES } from '@/domain/mood';
import { defaultCountUnit, formatUnit } from '@/domain/project';
import { formatValue } from '@/domain/quantity';
import { useT } from '@/i18n';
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
type StatsT = ReturnType<typeof useT>['t'];

function duration(seconds: number, t: StatsT) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const rest = seconds % 60;
  return (
    [
      hours && t('annual.durationHours', { count: hours }),
      minutes && t('annual.durationMinutes', { count: minutes }),
      rest && t('annual.durationSeconds', { count: rest }),
    ]
      .filter(Boolean)
      .join(' ') || t('annual.durationSeconds', { count: 0 })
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
const rateLineKeys = {
  day: 'annual.rateLineDay',
  week: 'annual.rateLineWeek',
  month: 'annual.rateLineMonth',
} as const;
const currentStatusKeys = {
  day: { met: 'annual.currentDayMet', inProgress: 'annual.currentDayInProgress' },
  week: { met: 'annual.currentWeekMet', inProgress: 'annual.currentWeekInProgress' },
  month: { met: 'annual.currentMonthMet', inProgress: 'annual.currentMonthInProgress' },
} as const;

function ProjectSummary({ item, onPress }: { item: Report['projects'][number]; onPress: () => void }) {
  const { t } = useT('stats');
  const { colors } = useTheme();
  const { project, rates, current, total } = item;
  const measure = project.ruleVersions[0]?.rule.measure;
  const amount =
    measure?.mode === 'duration'
      ? duration(total, t)
      : measure
        ? `${formatValue(total, measure)} ${formatUnit(project.unit, total)}`
        : `${total} ${defaultCountUnit(total)}`;
  const periods = rateUnits.filter((unit) => rates[unit].planned > 0);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={t('annual.projectHint')}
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
                  {t(rateLineKeys[unit], { done, count: planned })}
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
            {t(met ? currentStatusKeys[unit].met : currentStatusKeys[unit].inProgress)}
          </AppText>
        ))}
        {!periods.length && !current.length ? (
          <AppText variant="caption" tone="secondary">
            {t('annual.noPlan')}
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
  const { t } = useT('stats');
  const router = useRouter();
  const { colors } = useTheme();
  const { distribution, moods } = report;
  const faces = MOOD_FACES.filter((face) => distribution.counts[face] > 0);
  return (
    <View>
      <View style={styles.section}>
        <AppText variant="title2">{t('annual.yearMoodsTitle')}</AppText>
        <AppText variant="caption" tone="secondary">
          {t('annual.moodTotal', { count: moods.length })}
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
                accessibilityHint={t('annual.moodFaceHint')}
                onPress={() =>
                  showMoodDays(
                    t('annual.moodFaceShare', { label, percent }),
                    moods.filter((m) => m.face === face),
                    router,
                  )
                }
                style={({ pressed }) => [styles.face, pressed && styles.pressed]}
              >
                <MoodFaceIcon face={face} size={50} />
                <AppText variant="label">{label}</AppText>
                <AppText variant="caption" color={colors.primary}>
                  {t('annual.dayCount', { count })}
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
              t('annual.unscoredTitle'),
              moods.filter((m) => !m.face),
              router,
            )
          }
        >
          <AppText variant="caption" tone="secondary">
            {faces.length
              ? t('annual.unscoredExtra', { count: distribution.unscored })
              : t('annual.unscoredOnly', { count: distribution.unscored })}
          </AppText>
          <JournalIcon name="right" size={15} color={colors.textSecondary} />
        </Pressable>
      ) : null}
    </View>
  );
}

export function AnnualReviewView({ initialYear }: { initialYear?: string }) {
  const { t } = useT('stats');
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
  const heroCount = recorded || report.moods.length;
  const hasContent = recorded > 0 || report.moods.length > 0;
  const showYears = years.max > years.min;
  const scope = year === years.max ? t('annual.asOf', { date: formatMonthDay(report.to) }) : t('annual.fullYear');
  const scopeLabel = showYears ? scope : t('annual.yearScope', { year, scope });
  const showFocus = () =>
    showDays(
      t('annual.focusDatesTitle'),
      report.focus.map((day) => day.date),
      new Map(report.focus.map((day) => [day.date, formatMonthDay(day.date) + ' · ' + duration(day.seconds, t)])),
    );
  return (
    <DotPaper>
      <TopBar
        title={t('annualPoster.title')}
        onBack={() => leaveAnnualReview(router)}
        right={
          recorded ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('annual.previewShareA11y')}
              style={styles.action}
              onPress={() => sharePreview(report, year)}
            >
              <AppText variant="callout" tone="link">
                {t('actions.share', { ns: 'common' })}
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
              accessibilityLabel={t('annual.prevYear')}
              disabled={year <= years.min}
              accessibilityState={{ disabled: year <= years.min }}
              onPress={() => setPicked(year - 1)}
              style={[styles.action, year <= years.min && styles.disabled]}
            >
              <Icon name="chevron-left" size={20} />
            </Pressable>
            <AppText variant="title2">{t('annual.yearLabel', { year })}</AppText>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('annual.nextYear')}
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
              accessibilityHint={t('annual.recordDatesHint')}
              onPress={() =>
                recorded
                  ? showDays(t('annual.checkinDatesTitle'), report.recordDates)
                  : showMoodDays(t('annual.moodDatesTitle'), report.moods, router)
              }
              style={({ pressed }) => [styles.hero, pressed && styles.pressed]}
            >
              <View style={styles.body}>
                <AppText variant="label" tone="secondary">
                  {scopeLabel}
                </AppText>
                <View style={styles.metric}>
                  <CountUpText
                    key={year}
                    value={heroCount}
                    playKey={'annual-record-' + year}
                    variant="numberXL"
                    color={colors.primary}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    style={[styles.digits, compact && styles.smallDigits]}
                  />
                  <AppText variant="title3">{t('annualPoster.dayUnit', { count: heroCount })}</AppText>
                </View>
                <View style={styles.link}>
                  <AppText variant="callout" tone="link">
                    {recorded ? t('annual.heroRecorded') : t('annual.heroMoods')}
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
                    onPress={() => showDays(t('annualPoster.perfectLabel'), report.perfectDates)}
                    style={styles.highlight}
                  >
                    <AppText variant="caption" tone="secondary">
                      {t('annualPoster.perfectLabel')}
                    </AppText>
                    <View style={styles.link}>
                      <AppText variant="title3" style={styles.name}>
                        {t('annual.dayCount', { count: report.perfectDates.length })}
                      </AppText>
                      <JournalIcon name="right" size={15} color={colors.primary} />
                    </View>
                  </Pressable>
                ) : null}
                {report.focusSeconds ? (
                  <Pressable accessibilityRole="button" onPress={showFocus} style={styles.highlight}>
                    <AppText variant="caption" tone="secondary">
                      {t('annual.totalFocus')}
                    </AppText>
                    <View style={styles.link}>
                      <AppText variant="title3" style={styles.name}>
                        {duration(report.focusSeconds, t)}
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
            <AppText variant="title3">{t('annual.emptyTitle', { year })}</AppText>
            {showYears ? (
              <AppText variant="callout" tone="secondary">
                {t('annual.emptyHint')}
              </AppText>
            ) : null}
          </View>
        )}
        {report.projects.length ? (
          <View>
            <View style={styles.section}>
              <AppText variant="title2">{t('annual.projectsTitle')}</AppText>
              <Pressable
                accessibilityRole="button"
                style={styles.action}
                onPress={() =>
                  overlay.openSheet(() => (
                    <SheetTitle title={t('annual.howItWorks')} subtitle={t('annual.howItWorksBody')} />
                  ))
                }
              >
                <AppText variant="caption" tone="link">
                  {t('annual.howItWorks')}
                </AppText>
              </Pressable>
            </View>
            {report.projects.map((item) => (
              <ProjectSummary
                key={item.project.id}
                item={item}
                onPress={() =>
                  item.dates.length
                    ? showDays(
                        t('annual.projectRecordsTitle', { name: item.project.name, year }),
                        item.dates,
                        undefined,
                        (date) => openDayRecords(item.project.id, date),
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
