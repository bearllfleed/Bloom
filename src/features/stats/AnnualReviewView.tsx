import { useRouter } from 'expo-router';
import { useState } from 'react';
import { FlatList, Share, StyleSheet, View } from 'react-native';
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
import { DotPaper } from '@/ui/components/DotPaper';
import { SheetTitle } from '@/ui/components/SheetTitle';
import { StickerCard } from '@/ui/components/StickerCard';
import { TopBar } from '@/ui/components/TopBar';
import { inset, space } from '@/ui/tokens';

import { openDay } from './DayList';

const rateUnits = ['day', 'week', 'month'] as const;

function duration(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  if (hours) return `${hours} 小时 ${minutes % 60} 分`;
  if (minutes) return `${minutes} 分 ${seconds % 60} 秒`;
  return `${seconds} 秒`;
}

function showDays(title: string, dates: readonly string[], labels?: ReadonlyMap<string, string>, open = openDay) {
  let selected: string | undefined;
  overlay.openSheet(
    (close) => (
      <FlatList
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

function sharePreview(message: string, excludesHealth: boolean) {
  let confirmed = false;
  overlay.openSheet(
    (close) => (
      <View style={styles.list}>
        <SheetTitle title="分享预览" subtitle="仅分享下列汇总。不含项目名称、心情、照片、备注或健康数据。" />
        {excludesHealth ? (
          <AppText variant="caption" tone="secondary">
            已排除健康关联项目并重新统计，数字可能与年报不同。
          </AppText>
        ) : null}
        <AppText variant="body">{message}</AppText>
        <CandyButton
          label="确认并打开系统分享"
          onPress={() => {
            confirmed = true;
            close();
          }}
        />
        <CandyButton label="取消" variant="text" onPress={close} />
      </View>
    ),
    {
      onClosed: () => {
        if (confirmed) void Share.share({ message }).catch(() => overlay.toast('未能打开分享，请重试'));
      },
    },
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
  const [faceFilter, setFaceFilter] = useState<string | null>(null);
  const hasContent = report.recordDates.length > 0 || report.moods.length > 0;

  const header = (
    <View style={styles.list}>
      <View style={styles.year}>
        <CandyButton
          label="上一年"
          variant="text"
          size="sm"
          disabled={year <= years.min}
          onPress={() => {
            setFaceFilter(null);
            setPicked(year - 1);
          }}
        />
        <AppText variant="title1">{year}</AppText>
        <CandyButton
          label="下一年"
          variant="text"
          size="sm"
          disabled={year >= years.max}
          onPress={() => {
            setFaceFilter(null);
            setPicked(year + 1);
          }}
        />
      </View>
      <StickerCard>
        <View style={styles.list}>
          <AppText variant="title3">这一年的记录</AppText>
          <AppText variant="caption" tone="secondary">
            {report.from} 至 {report.to} · 按记录归属日
          </AppText>
          <View style={styles.tiles}>
            <CandyButton
              label={`记录 ${report.recordDates.length} 天`}
              variant="secondary"
              size="sm"
              disabled={!report.recordDates.length}
              onPress={() => showDays('有记录的日期', report.recordDates)}
            />
            <CandyButton
              label={`完美日 ${report.perfectDates.length} 天`}
              variant="secondary"
              size="sm"
              disabled={!report.perfectDates.length}
              onPress={() => showDays('完美日', report.perfectDates)}
            />
          </View>
          <CandyButton
            label={`专注 ${duration(report.focusSeconds)}`}
            variant="secondary"
            size="sm"
            disabled={!report.focusSeconds}
            onPress={() =>
              showDays(
                '专注入账日期',
                report.focus.map((day) => day.date),
                new Map(
                  report.focus.map((day) => [day.date, `${formatMonthDay(day.date)} · ${duration(day.seconds)}`]),
                ),
              )
            }
          />
          {!hasContent ? (
            <AppText variant="caption" tone="secondary">
              这一年还没有可回顾的记录。可以切换年份查看。
            </AppText>
          ) : null}
          <CandyButton
            label="预览可分享摘要"
            variant="text"
            size="sm"
            disabled={!report.recordDates.length}
            onPress={() => sharePreview(report.shareText, report.shareExcludesHealth)}
          />
        </View>
      </StickerCard>
      {report.projects.length ? (
        <StickerCard>
          <View style={styles.list}>
            <AppText variant="title3">项目达标情况</AppText>
            <AppText variant="caption" tone="secondary">
              按日、周、月分别统计。跨年周期归结束日，未结束的周期不计入达标率。
            </AppText>
            {report.projects.map(({ project, rates, current, total, dates }) => {
              const measurement = project.ruleVersions[0]?.rule.measure;
              return (
                <StickerCard
                  key={project.id}
                  onPress={() =>
                    dates.length
                      ? showDays(`${project.name} · ${year} 年记录`, dates, undefined, (date) =>
                          openDayRecords(project.id, date),
                        )
                      : router.push(`/project/${project.id}`)
                  }
                  accessibilityHint="查看项目明细"
                >
                  <AppText variant="callout">{project.name}</AppText>
                  <AppText variant="caption" tone="secondary">
                    年内累计{' '}
                    {measurement?.mode === 'duration'
                      ? duration(total)
                      : `${measurement ? formatValue(total, measurement) : total} ${measurement ? project.unit : '次'}`}
                  </AppText>
                  {rateUnits.map((unit) => {
                    const { done, planned } = rates[unit];
                    return planned ? (
                      <AppText key={unit} variant="caption">
                        按{unit} · {done}/{planned} 达标（{Math.round((done / planned) * 100)}%）
                      </AppText>
                    ) : null;
                  })}
                  {current.map(({ unit, met }) => (
                    <AppText key={unit} variant="caption" tone="secondary">
                      本{unit}进行中 · {met ? '已达标' : '未达标'}
                    </AppText>
                  ))}
                  {!current.length && !rateUnits.some((unit) => rates[unit].planned) ? (
                    <AppText variant="caption" tone="secondary">
                      暂无计划
                    </AppText>
                  ) : null}
                </StickerCard>
              );
            })}
          </View>
        </StickerCard>
      ) : null}
      {report.moods.length ? (
        <StickerCard>
          <View style={styles.list}>
            <AppText variant="title3">心情分布</AppText>
            <AppText variant="caption" tone="secondary">
              已选表情 {report.distribution.scored} 天 · 未选 {report.distribution.unscored} 天
            </AppText>
            {MOOD_FACES.filter((face) => report.distribution.counts[face] > 0).map((face) => (
              <CandyButton
                key={face}
                variant={faceFilter === face ? 'primary' : 'secondary'}
                size="sm"
                sound={false}
                icon={<MoodFaceIcon face={face} size={18} />}
                label={`${moodCopy.faces[face]} · ${report.distribution.counts[face]} 天 · ${Math.round((report.distribution.counts[face] / report.distribution.scored) * 100)}%`}
                onPress={() => setFaceFilter(face === faceFilter ? null : face)}
              />
            ))}
            {report.distribution.unscored > 0 ? (
              <CandyButton
                label="未选表情"
                variant={faceFilter === 'unscored' ? 'primary' : 'secondary'}
                size="sm"
                sound={false}
                onPress={() => setFaceFilter(faceFilter === 'unscored' ? null : 'unscored')}
              />
            ) : null}
          </View>
        </StickerCard>
      ) : null}
    </View>
  );

  return (
    <View style={styles.root}>
      <TopBar title="年度回顾" onBack={() => router.back()} />
      <DotPaper>
        <FlatList
          data={faceFilter ? report.moods.filter((mood) => (mood.face ?? 'unscored') === faceFilter).reverse() : []}
          keyExtractor={(mood) => mood.id}
          ListHeaderComponent={header}
          contentContainerStyle={[styles.content, { paddingBottom: space.xl + insets.bottom }]}
          renderItem={({ item: mood }) => (
            <CandyButton
              label={`查看 ${formatMonthDay(mood.date)}`}
              variant="secondary"
              size="sm"
              onPress={() => router.push(readMoodPath(mood.id))}
            />
          )}
        />
      </DotPaper>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { padding: inset.page, gap: space.sm },
  list: { gap: space.sm },
  year: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
});
