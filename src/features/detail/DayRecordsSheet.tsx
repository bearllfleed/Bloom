/**
 * 某天记录面板（手绘水彩手账版）：这一天的打卡记录，支持修改数值、左滑删除；
 * 可打卡时以水彩苔绿按钮「打卡 / 再打一次」，不可打卡时展示原因说明。
 */
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';

import { formatMonthDayWeekday } from '@/domain/date';
import { formatValue } from '@/domain/quantity';
import { isTimesKind } from '@/domain/rule';
import type { LocalDate } from '@/domain/types';
import { detailCopy, historyCopy } from '@/copy/project';
import { blockReasonCopy } from '@/copy/today';
import { useLiveQuery } from '@/features/common/useLiveQuery';
import { deleteRecordWithUndo, recordTimeLabel } from '@/features/history/recordActions';
import { openAmount } from '@/features/today/AmountSheet';
import { checkInWithFeedback } from '@/features/today/checkInFlow';
import { healthWaterService } from '@/services/healthWaterService';
import { getDayRecords } from '@/services/queries';
import { overlay } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { SheetTitle } from '@/ui/components/SheetTitle';
import { SwipeToDelete } from '@/ui/components/SwipeToDelete';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { space } from '@/ui/tokens';
import {
  SketchBox,
  SketchButton,
  SketchChevron,
  SketchChip,
  SketchUnderline,
  useSketchPalette,
} from '@/ui/windowJournal/SketchPrimitives';

function DayRecordsContent({ projectId, date, close }: { projectId: string; date: LocalDate; close: () => void }) {
  const { colors } = useTheme();
  const sketch = useSketchPalette();
  const { height: windowHeight } = useWindowDimensions();
  const view = useLiveQuery(() => getDayRecords(projectId, date), [projectId, date], ['projects', 'checkins', 'clock']);
  if (!view) return null;
  const { project, state, records } = view;
  const measure = state.rule?.measure;
  const water = measure?.mode === 'amount' ? healthWaterService.day(project, date) : null;
  const status = measure
    ? formatValue(state.count, measure) + ' ' + project.unit + ' · ' + records.length + ' 笔'
    : records.length === 0
      ? detailCopy.notDone
      : isTimesKind(state.rule.kind) || state.target === null
        ? detailCopy.timesOnDay(state.count, project.unit)
        : detailCopy.completed(Math.min(state.count, state.target), state.target);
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

  return (
    <View style={styles.root}>
      <SheetTitle title={`${formatMonthDayWeekday(date)} · ${project.name}`} subtitle={status} />
      {water && measure ? (
        <SketchBox radius={14} seed={83} fill={colors.journalBg} stroke={sketch.inkSoft} style={styles.waterCard}>
          <AppText variant="caption" tone="secondary" style={styles.flex}>
            健康 {formatValue(water.health, measure)} · 手动 {formatValue(water.manual, measure)} {project.unit} ·
            当前使用{water.source === 'health' ? '健康' : '手动'}
          </AppText>
          <SketchChip
            size="md"
            label={water.source === 'health' ? '改用手动' : '改用健康'}
            onPress={() => {
              if (!healthWaterService.choose(project, date, water.source === 'health' ? 'manual' : 'health'))
                overlay.toast('未能更改来源');
            }}
          />
        </SketchBox>
      ) : null}
      {records.length > 0 ? (
        <SketchBox radius={16} seed={84} fill={sketch.cardFill} stroke={sketch.ink} style={styles.recordsCard}>
          <ScrollView style={{ maxHeight: Math.min(340, windowHeight * 0.44) }} showsVerticalScrollIndicator={false}>
            {records.map((record, idx) => {
              const editable = Boolean(measure && !record.sessionId);
              const row = (
                <View style={[styles.record, { backgroundColor: sketch.cardFill }]}>
                  <AppText variant="numberS">
                    {recordTimeLabel(record)}
                    {measure ? ' · ' + formatValue(record.valueMinor ?? 1, measure) + project.unit : ''}
                  </AppText>
                  {record.note ? (
                    <AppText variant="callout" tone="primary" numberOfLines={2} style={styles.note}>
                      {record.note}
                    </AppText>
                  ) : (
                    <View style={styles.note} />
                  )}
                  {editable ? <SketchChevron size={15} color={sketch.inkSoft} /> : null}
                </View>
              );
              return (
                <View key={record.id}>
                  {idx > 0 ? <SketchUnderline dashed seed={80 + idx} strokeWidth={1} style={styles.divider} /> : null}
                  <SwipeToDelete
                    label={historyCopy.delete}
                    onDelete={() =>
                      void overlay
                        .confirm({
                          title: '删除这条记录？',
                          message: '会重新计算该日与周期进度。',
                          confirmLabel: '删除',
                          cancelLabel: '取消',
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
                            overlay.toast('计时来源请从专注日志管理');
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
            })}
          </ScrollView>
        </SketchBox>
      ) : null}
      {reason ? (
        <AppText variant="callout" tone="secondary" align="center" style={styles.reason}>
          {reason}
        </AppText>
      ) : (
        <SketchButton
          label={state.count > 0 ? detailCopy.checkAgain : detailCopy.checkIn}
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
  root: { gap: space.md, paddingBottom: space.sm },
  flex: { flex: 1 },
  waterCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  recordsCard: { overflow: 'hidden', paddingVertical: 4 },
  divider: { marginHorizontal: 14 },
  record: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  note: { flex: 1 },
  reason: { paddingVertical: space.md },
});
