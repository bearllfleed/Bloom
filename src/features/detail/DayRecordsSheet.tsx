/**
 * 某天记录面板：
 * - 使用原生圆角卡片 + hairline 细分隔线，避免 SVG 外框与不透明滑动行错位断线；
 * - 统一「左时间 + 来源/序号 · 右数值 + 操作符」信息层级，时长与年度回顾统一为「30 秒 / 15 分钟」；
 * - 同分钟连续 ≥ 4 笔且数值、来源相同的无备注记录支持「合并显示 / 展开全部」折叠切换；
 * - 按量项目提供「+ 常用量」与「其他数值」双按钮快捷记录，时长项目按日期区分「补记时长 / 再记时长」。
 */
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { formatMonthDayWeekday } from '@/domain/date';
import { formatValue } from '@/domain/quantity';
import { isTimesKind } from '@/domain/rule';
import type { CheckinRecord, CheckinSource, LocalDate, Measurement } from '@/domain/types';
import { detailCopy, historyCopy } from '@/copy/project';
import { blockReasonCopy } from '@/copy/today';
import { useLiveQuery } from '@/features/common/useLiveQuery';
import { deleteRecordWithUndo, recordTimeLabel } from '@/features/history/recordActions';
import { openAmount } from '@/features/today/AmountSheet';
import { checkInWithFeedback } from '@/features/today/checkInFlow';
import { translate, useT } from '@/i18n';
import { clock } from '@/platform/clock';
import { healthWaterService } from '@/services/healthWaterService';
import { getDayRecords } from '@/services/queries';
import { overlay } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { SwipeToDelete } from '@/ui/components/SwipeToDelete';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { space } from '@/ui/tokens';
import { SketchChevron, SketchChip } from '@/ui/windowJournal/SketchPrimitives';

const MERGE_RUN_THRESHOLD = 4;

export interface FormattedValue {
  num: string;
  unit: string;
  full: string;
}

export function formatDurationDisplay(seconds: number): FormattedValue {
  const safe = Math.max(0, Math.round(seconds));
  if (safe === 0) {
    const unit = translate('durationFormat.sec', { ns: 'project', count: 0 });
    return { num: '0', unit, full: `0 ${unit}` };
  }
  if (safe < 60) {
    const unit = translate('durationFormat.sec', { ns: 'project', count: safe });
    return { num: String(safe), unit, full: `${safe} ${unit}` };
  }
  if (safe < 3600 && safe % 60 === 0) {
    const mins = safe / 60;
    const unit = translate('durationFormat.min', { ns: 'project', count: mins });
    return { num: String(mins), unit, full: `${mins} ${unit}` };
  }
  if (safe % 3600 === 0) {
    const hrs = safe / 3600;
    const unit = translate('durationFormat.hr', { ns: 'project', count: hrs });
    return { num: String(hrs), unit, full: `${hrs} ${unit}` };
  }
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor(safe / 60) % 60;
  const rest = safe % 60;
  const full = [
    hours && translate('durationFormat.partHour', { ns: 'project', count: hours }),
    minutes && translate('durationFormat.partMin', { ns: 'project', count: minutes }),
    rest && translate('durationFormat.partSec', { ns: 'project', count: rest }),
  ]
    .filter(Boolean)
    .join(' ');
  return { num: full, unit: '', full };
}

export function formatAmountWithCommas(value: number, measure: Measurement): string {
  const raw = formatValue(value, measure);
  const [intPart, decPart] = raw.split('.');
  const formattedInt = intPart!.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return decPart !== undefined ? `${formattedInt}.${decPart}` : formattedInt;
}

export function formatRecordValue(value: number, measure: Measurement | undefined, unit: string): FormattedValue {
  if (measure?.mode === 'duration') return formatDurationDisplay(value);
  const num = measure ? formatAmountWithCommas(value, measure) : String(value);
  return { num, unit, full: `${num} ${unit}` };
}

export function sourceLabelOf(record: CheckinRecord): { label: string; isFocus: boolean } {
  if (record.sessionId) return { label: translate('source.focus', { ns: 'project' }), isFocus: true };
  if (record.source === 'widget') return { label: translate('source.widget', { ns: 'project' }), isFocus: false };
  if (record.source === 'notification')
    return { label: translate('source.notification', { ns: 'project' }), isFocus: false };
  return { label: translate('source.manual', { ns: 'project' }), isFocus: false };
}

export type RecordListEntry =
  | { kind: 'single'; record: CheckinRecord; seq: number }
  | {
      kind: 'group';
      key: string;
      timeLabel: string;
      source: CheckinSource;
      isFocus: boolean;
      valueMinor: number;
      records: CheckinRecord[];
      startSeq: number;
      endSeq: number;
    };

export function groupConsecutiveRecords(
  records: readonly CheckinRecord[],
  timeOf: (record: CheckinRecord) => string,
): RecordListEntry[] {
  const entries: RecordListEntry[] = [];
  const total = records.length;
  let i = 0;

  while (i < total) {
    const first = records[i]!;
    const timeLabel = timeOf(first);
    const val = first.valueMinor ?? 1;
    const isFocus = Boolean(first.sessionId);

    if (first.note) {
      entries.push({ kind: 'single', record: first, seq: total - i });
      i += 1;
      continue;
    }

    let j = i + 1;
    while (j < total) {
      const next = records[j]!;
      if (
        next.note ||
        timeOf(next) !== timeLabel ||
        (next.valueMinor ?? 1) !== val ||
        next.source !== first.source ||
        Boolean(next.sessionId) !== isFocus
      ) {
        break;
      }
      j += 1;
    }

    const runLength = j - i;
    if (runLength >= MERGE_RUN_THRESHOLD) {
      const slice = records.slice(i, j);
      entries.push({
        kind: 'group',
        key: `group-${first.id}`,
        timeLabel,
        source: first.source,
        isFocus,
        valueMinor: val,
        records: slice,
        startSeq: total - i,
        endSeq: total - j + 1,
      });
    } else {
      for (let k = i; k < j; k++) {
        entries.push({ kind: 'single', record: records[k]!, seq: total - k });
      }
    }
    i = j;
  }

  return entries;
}

function DayRecordsContent({ projectId, date, close }: { projectId: string; date: LocalDate; close: () => void }) {
  const { colors, scheme } = useTheme();
  const { t } = useT('project');
  const dark = scheme === 'dark';
  const { height: windowHeight } = useWindowDimensions();
  const [mergedGroups, setMergedGroups] = useState<boolean>(false);
  const [expandedGroupKeys, setExpandedGroupKeys] = useState<Record<string, boolean>>({});
  const view = useLiveQuery(() => getDayRecords(projectId, date), [projectId, date], ['projects', 'checkins', 'clock']);

  const viewRecords = view?.records;
  const entries = useMemo(() => groupConsecutiveRecords(viewRecords ?? [], recordTimeLabel), [viewRecords]);
  const hasCollapsibleGroups = useMemo(() => entries.some((entry) => entry.kind === 'group'), [entries]);

  if (!view) return null;
  const { project, state, records } = view;
  const today = clock.today();
  const isPastDate = date < today;
  const measure = state.rule?.measure;
  const water = measure?.mode === 'amount' ? healthWaterService.day(project, date) : null;

  const surfaceFill = dark ? '#323236' : colors.card;
  const mutedChipBg = dark ? 'rgba(233, 231, 227, 0.08)' : colors.sunken;
  const focusChipBg = dark ? 'rgba(230, 164, 119, 0.14)' : 'rgba(172, 71, 28, 0.10)';
  const completedBadgeBg = dark ? 'rgba(165, 188, 152, 0.14)' : colors.accentSoft;
  const completedBadgeText = dark ? colors.primary : colors.successText;
  const progressTrackBg = dark ? 'rgba(233, 231, 227, 0.08)' : colors.weak;

  const totalFormatted = measure ? formatRecordValue(state.count, measure, project.unit) : null;
  const goalFormatted =
    measure && state.target !== null && state.target > 0
      ? formatRecordValue(state.target, measure, project.unit)
      : null;

  const summaryMain = measure
    ? goalFormatted && measure.mode === 'amount'
      ? `${totalFormatted!.num} / ${goalFormatted.full}`
      : totalFormatted!.full
    : records.length === 0
      ? detailCopy.notDone
      : isTimesKind(state.rule.kind) || state.target === null
        ? detailCopy.timesOnDay(state.count, project.unit)
        : detailCopy.completed(Math.min(state.count, state.target), state.target);

  const countText = records.length > 0 ? t('dayRecords.countSummary', { count: records.length }) : null;
  const showCompletedBadge = Boolean(state.dayCompleted && state.target !== null);
  const showPastBadge = !showCompletedBadge && isPastDate && records.length > 0;
  const progressRatio =
    measure && state.target !== null && state.target > 0 ? Math.min(1, Math.max(0, state.count / state.target)) : null;

  const reason =
    measure && state.tapAction === 'menu'
      ? null
      : state.tapAction === 'checkIn'
        ? null
        : state.tapAction === 'menu'
          ? blockReasonCopy.dailyFull
          : state.blockReason
            ? blockReasonCopy[state.blockReason]
            : null;

  const displayItems: (
    { kind: 'single'; record: CheckinRecord; seq: number } | Extract<RecordListEntry, { kind: 'group' }>
  )[] = [];
  for (const entry of entries) {
    if (entry.kind === 'single') {
      displayItems.push(entry);
      continue;
    }
    const isCollapsed = mergedGroups && !expandedGroupKeys[entry.key];
    if (isCollapsed) {
      displayItems.push(entry);
    } else {
      entry.records.forEach((record, idx) => {
        displayItems.push({ kind: 'single', record, seq: entry.startSeq - idx });
      });
    }
  }

  const allCollapsibleMerged =
    hasCollapsibleGroups &&
    mergedGroups &&
    entries.every((entry) => entry.kind !== 'group' || !expandedGroupKeys[entry.key]);
  const hiddenRowCount = records.length - displayItems.length;
  const showScrollFade = displayItems.length > 4;
  const hasFocusRecord = records.some((record) => Boolean(record.sessionId));
  const hasEditableRecord = Boolean(measure && records.some((record) => !record.sessionId));
  const hintText = hasEditableRecord
    ? hasFocusRecord
      ? t('dayRecords.hintEditableWithFocus')
      : t('dayRecords.hintEditable')
    : hasFocusRecord
      ? t('dayRecords.hintFocusOnly')
      : t('dayRecords.hintSwipeDelete');

  const quickAmount = measure?.mode === 'amount' ? (measure.quick ?? records[0]?.valueMinor) : undefined;
  const showDualAmountButtons = Boolean(measure?.mode === 'amount' && quickAmount && quickAmount > 0);
  const durationBtnLabel = isPastDate
    ? t('dayRecords.logDurationPast')
    : state.count > 0
      ? t('dayRecords.logDurationAgain')
      : t('dayRecords.logDuration');

  const renderSingleRecord = (record: CheckinRecord, seq: number, showDivider: boolean) => {
    const editable = Boolean(measure && !record.sessionId);
    const { label: sourceLabel, isFocus } = sourceLabelOf(record);
    const valueInfo = measure ? formatRecordValue(record.valueMinor ?? 1, measure, project.unit) : null;

    const row = (
      <View style={[styles.recordRow, { backgroundColor: surfaceFill }]}>
        <AppText variant="caption" tone="secondary" style={styles.recordTime}>
          {recordTimeLabel(record)}
        </AppText>
        <View style={styles.recordMiddle}>
          <View style={styles.recordMetaLine}>
            <View style={[styles.sourceChip, { backgroundColor: isFocus ? focusChipBg : mutedChipBg }]}>
              <AppText variant="micro" color={isFocus ? colors.emphasis : colors.textSecondary}>
                {sourceLabel}
              </AppText>
            </View>
            {records.length > 1 ? (
              <AppText variant="micro" tone="muted" style={styles.tabular}>
                {`#${seq}`}
              </AppText>
            ) : null}
          </View>
          {record.note ? (
            <AppText variant="callout" tone="primary" numberOfLines={2} style={styles.recordNote}>
              {record.note}
            </AppText>
          ) : null}
        </View>
        <View style={styles.recordRight}>
          {valueInfo ? (
            <View style={styles.valueInline}>
              <AppText variant="callout" style={styles.valueNum}>
                {valueInfo.num}
              </AppText>
              {valueInfo.unit ? (
                <AppText variant="caption" tone="secondary">
                  {valueInfo.unit}
                </AppText>
              ) : null}
            </View>
          ) : null}
          {editable ? <SketchChevron size={14} color={colors.textMuted} /> : null}
        </View>
      </View>
    );

    return (
      <View key={record.id}>
        {showDivider ? <View style={[styles.rowDivider, { backgroundColor: colors.hairline }]} /> : null}
        <SwipeToDelete
          label={historyCopy.delete}
          onDelete={() =>
            void overlay
              .confirm({
                title: t('dayRecords.deleteTitle'),
                message: t('dayRecords.deleteMessage'),
                confirmLabel: t('actions.delete', { ns: 'common' }),
                cancelLabel: t('actions.cancel', { ns: 'common' }),
                destructive: true,
              })
              .then((ok) => {
                if (ok) deleteRecordWithUndo(record.id);
              })
          }
        >
          {measure ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                if (record.sessionId) {
                  overlay.toast(t('dayRecords.focusManageToast'));
                  return;
                }
                close();
                openAmount({
                  project,
                  date,
                  measure,
                  total: state.count,
                  edit: { id: record.id, value: record.valueMinor ?? 1 },
                });
              }}
            >
              {row}
            </Pressable>
          ) : (
            row
          )}
        </SwipeToDelete>
      </View>
    );
  };

  const renderGroupRow = (group: Extract<RecordListEntry, { kind: 'group' }>, showDivider: boolean) => {
    const unitInfo = formatRecordValue(group.valueMinor, measure, project.unit);
    const totalInfo = formatRecordValue(group.valueMinor * group.records.length, measure, project.unit);
    return (
      <View key={group.key}>
        {showDivider ? <View style={[styles.rowDivider, { backgroundColor: colors.hairline }]} /> : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('dayRecords.expandGroupA11y', {
            time: group.timeLabel,
            count: group.records.length,
          })}
          onPress={() =>
            setExpandedGroupKeys((prev) => ({
              ...prev,
              [group.key]: true,
            }))
          }
          style={[styles.recordRow, { backgroundColor: surfaceFill }]}
        >
          <AppText variant="caption" tone="secondary" style={styles.recordTime}>
            {group.timeLabel}
          </AppText>
          <View style={styles.recordMiddle}>
            <View style={styles.recordMetaLine}>
              <AppText variant="callout" color={colors.emphasis} style={styles.groupMultiplier}>
                {`${unitInfo.full} × ${group.records.length}`}
              </AppText>
            </View>
          </View>
          <View style={styles.recordRight}>
            <AppText variant="caption" tone="secondary" style={styles.tabular}>
              {t('dayRecords.groupTotal', { total: totalInfo.num })}
            </AppText>
            <View style={styles.chevronDown}>
              <SketchChevron size={14} color={colors.textMuted} />
            </View>
          </View>
        </Pressable>
      </View>
    );
  };

  const fadeId = dark ? 'recordsFadeDark' : 'recordsFadeLight';

  return (
    <View style={styles.root}>
      <View style={styles.headerRow}>
        <View style={styles.headerText}>
          <AppText variant="title2" accessibilityRole="header" numberOfLines={1}>
            {`${formatMonthDayWeekday(date)} · ${project.name}`}
          </AppText>
          <View style={styles.summaryRow}>
            <AppText variant="caption" style={styles.summaryMain}>
              {summaryMain}
            </AppText>
            {countText ? (
              <>
                <View style={[styles.summaryDot, { backgroundColor: colors.textMuted }]} />
                <AppText variant="caption" tone="secondary" style={styles.tabular}>
                  {countText}
                </AppText>
              </>
            ) : null}
          </View>
        </View>
        {showCompletedBadge ? (
          <View style={[styles.statusBadge, { backgroundColor: completedBadgeBg }]}>
            <AppText variant="micro" color={completedBadgeText} style={styles.statusText}>
              {t('detail.goalMet')}
            </AppText>
          </View>
        ) : showPastBadge ? (
          <View style={[styles.statusBadge, { backgroundColor: mutedChipBg }]}>
            <AppText variant="micro" tone="secondary" style={styles.statusText}>
              {t('dayRecords.pastDateBadge')}
            </AppText>
          </View>
        ) : null}
      </View>

      {progressRatio !== null ? (
        <View style={[styles.progressTrack, { backgroundColor: progressTrackBg }]}>
          <View
            style={[
              styles.progressFill,
              { backgroundColor: colors.primary, width: `${Math.round(progressRatio * 100)}%` },
            ]}
          />
        </View>
      ) : null}

      {water && measure ? (
        <View style={[styles.waterCard, { backgroundColor: colors.journalBg, borderColor: colors.hairline }]}>
          <AppText variant="caption" tone="secondary" style={styles.flex}>
            {t('dayRecords.waterSummary', {
              health: formatAmountWithCommas(water.health, measure),
              manual: formatAmountWithCommas(water.manual, measure),
              unit: project.unit,
              active: water.source === 'health' ? t('dayRecords.waterSourceHealth') : t('dayRecords.waterSourceManual'),
            })}
          </AppText>
          <SketchChip
            size="md"
            label={water.source === 'health' ? t('dayRecords.switchToManual') : t('dayRecords.switchToHealth')}
            onPress={() => {
              if (!healthWaterService.choose(project, date, water.source === 'health' ? 'manual' : 'health'))
                overlay.toast(t('dayRecords.waterSwitchFailed'));
            }}
          />
        </View>
      ) : null}

      {records.length > 0 ? (
        <View style={[styles.recordsCard, { backgroundColor: surfaceFill, borderColor: colors.hairline }]}>
          <View style={styles.scrollHost}>
            <ScrollView
              style={{ maxHeight: Math.min(280, windowHeight * 0.4) }}
              showsVerticalScrollIndicator={showScrollFade}
              indicatorStyle={dark ? 'white' : 'black'}
            >
              {displayItems.map((item, idx) =>
                item.kind === 'group'
                  ? renderGroupRow(item, idx > 0)
                  : renderSingleRecord(item.record, item.seq, idx > 0),
              )}
            </ScrollView>
            {showScrollFade ? (
              <View pointerEvents="none" style={styles.fadeOverlay}>
                <Svg width="100%" height={22}>
                  <Defs>
                    <LinearGradient id={fadeId} x1="0%" y1="0%" x2="0%" y2="100%">
                      <Stop offset="0%" stopColor={surfaceFill} stopOpacity={0} />
                      <Stop offset="100%" stopColor={surfaceFill} stopOpacity={0.94} />
                    </LinearGradient>
                  </Defs>
                  <Rect width="100%" height={22} fill={`url(#${fadeId})`} />
                </Svg>
              </View>
            ) : null}
          </View>
          {hasCollapsibleGroups ? (
            <View style={[styles.footerBar, { borderTopColor: colors.hairline }]}>
              <AppText variant="caption" tone="secondary" style={styles.tabular}>
                {allCollapsibleMerged
                  ? t('dayRecords.mergedCount', { count: hiddenRowCount })
                  : showScrollFade
                    ? t('dayRecords.scrollMore', { count: records.length })
                    : t('dayRecords.consecutiveDetected')}
              </AppText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={allCollapsibleMerged ? t('dayRecords.expandAllA11y') : t('dayRecords.mergeAllA11y')}
                hitSlop={8}
                onPress={() => {
                  if (allCollapsibleMerged) {
                    setMergedGroups(false);
                    setExpandedGroupKeys({});
                  } else {
                    setMergedGroups(true);
                    setExpandedGroupKeys({});
                  }
                }}
                style={styles.footerToggle}
              >
                <AppText variant="caption" color={colors.primary} style={styles.footerToggleText}>
                  {allCollapsibleMerged ? t('dayRecords.expandAll') : t('dayRecords.mergeAll')}
                </AppText>
              </Pressable>
            </View>
          ) : null}
        </View>
      ) : null}

      {records.length > 0 ? (
        <AppText variant="micro" tone="muted" align="center" style={styles.hintLine}>
          {hintText}
        </AppText>
      ) : null}

      {reason ? (
        <AppText variant="callout" tone="secondary" align="center" style={styles.reason}>
          {reason}
        </AppText>
      ) : showDualAmountButtons && measure && quickAmount ? (
        <View style={styles.btnRow}>
          <CandyButton
            label={`+ ${formatAmountWithCommas(quickAmount, measure)} ${project.unit}`}
            style={styles.primaryFlex}
            onPress={() => {
              checkInWithFeedback(project, date, undefined, quickAmount);
            }}
          />
          <CandyButton
            variant="secondary"
            label={t('dayRecords.otherAmount')}
            onPress={() => {
              close();
              openAmount({ project, date, measure, total: state.count, recentValue: records[0]?.valueMinor });
            }}
          />
        </View>
      ) : (
        <CandyButton
          label={
            measure?.mode === 'duration'
              ? durationBtnLabel
              : measure
                ? t('detail.logOnce')
                : state.count > 0
                  ? detailCopy.checkAgain
                  : detailCopy.checkIn
          }
          onPress={() =>
            measure
              ? (close(),
                openAmount({ project, date, measure, total: state.count, recentValue: records[0]?.valueMinor }))
              : checkInWithFeedback(project, date)
          }
        />
      )}
    </View>
  );
}

export function openDayRecords(projectId: string, date: LocalDate) {
  overlay.openSheet((close) => <DayRecordsContent projectId={projectId} date={date} close={close} />);
}

const styles = StyleSheet.create({
  root: { gap: space.sm + 2, paddingBottom: space.sm },
  flex: { flex: 1 },
  tabular: { fontVariant: ['tabular-nums'] },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
    paddingBottom: 2,
  },
  headerText: {
    flex: 1,
    gap: 4,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  summaryMain: {
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  summaryDot: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
  },
  statusBadge: {
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
    marginTop: 2,
  },
  statusText: {
    fontWeight: '600',
  },
  progressTrack: {
    height: 4,
    borderRadius: 999,
    overflow: 'hidden',
    marginBottom: 2,
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
  },
  waterCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
  },
  recordsCard: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  scrollHost: {
    position: 'relative',
  },
  fadeOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 22,
  },
  rowDivider: {
    height: StyleSheet.hairlineWidth,
    marginHorizontal: 14,
  },
  recordRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 48,
  },
  recordTime: {
    minWidth: 44,
    fontVariant: ['tabular-nums'],
  },
  recordMiddle: {
    flex: 1,
    gap: 3,
    minWidth: 0,
  },
  recordMetaLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sourceChip: {
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  recordNote: {
    marginTop: 1,
  },
  recordRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  valueInline: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 2,
  },
  valueNum: {
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  groupMultiplier: {
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  chevronDown: {
    transform: [{ rotate: '90deg' }],
  },
  footerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  footerToggle: {
    minHeight: 28,
    justifyContent: 'center',
    paddingLeft: 8,
  },
  footerToggleText: {
    fontWeight: '600',
  },
  hintLine: {
    marginTop: 2,
    marginBottom: 2,
  },
  btnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  primaryFlex: {
    flex: 1,
  },
  reason: { paddingVertical: space.md },
});
