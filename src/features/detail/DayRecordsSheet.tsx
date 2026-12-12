/**
 * 某天记录面板（第 1 期 1-6）：这一天的打卡记录，点一条改备注、左滑删除；
 * 可打卡时显示"打卡 / 再打一次"，不能时换成一行原因说明。背后月历同步开花。
 */
import { formatValue } from '@/domain/quantity';
import { openAmount } from '@/features/today/AmountSheet';
import { healthWaterService } from '@/services/healthWaterService';
import { Pressable, StyleSheet, View } from 'react-native';

import { formatMonthDayWeekday } from '@/domain/date';
import { isTimesKind } from '@/domain/rule';
import type { LocalDate } from '@/domain/types';
import { detailCopy, historyCopy } from '@/copy/project';
import { blockReasonCopy } from '@/copy/today';
import { useLiveQuery } from '@/features/common/useLiveQuery';
import { deleteRecordWithUndo, recordTimeLabel } from '@/features/history/recordActions';
import { openNoteSheet } from '@/features/today/NoteSheet';
import { checkInWithFeedback } from '@/features/today/checkInFlow';
import { getDayRecords } from '@/services/queries';
import { overlay } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { SheetTitle } from '@/ui/components/SheetTitle';
import { SwipeToDelete } from '@/ui/components/SwipeToDelete';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { radius, space } from '@/ui/tokens';

function DayRecordsContent({ projectId, date, close }: { projectId: string; date: LocalDate; close: () => void }) {
  const { colors } = useTheme();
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
        <View style={styles.root}>
          <AppText variant="caption" tone="secondary">
            健康 {formatValue(water.health, measure)} · 手动 {formatValue(water.manual, measure)} {project.unit} ·
            当前使用{water.source === 'health' ? '健康' : '手动'}
          </AppText>
          <CandyButton
            size="sm"
            variant="secondary"
            label={water.source === 'health' ? '改用手动' : '改用健康'}
            onPress={() => {
              if (!healthWaterService.choose(project, date, water.source === 'health' ? 'manual' : 'health'))
                overlay.toast('未能更改来源');
            }}
          />
        </View>
      ) : null}
      {records.map((record) => {
        const row = (
          <View style={[styles.record, { backgroundColor: colors.sunken }]}>
            <AppText variant="numberS">
              {recordTimeLabel(record)}
              {measure ? ' · ' + formatValue(record.valueMinor ?? 1, measure) + project.unit : ''}
            </AppText>
            {project.noteEnabled || record.note ? (
              <AppText variant="callout" tone={record.note ? 'primary' : 'muted'} numberOfLines={2} style={styles.note}>
                {record.note || historyCopy.notePlaceholder}
              </AppText>
            ) : null}
          </View>
        );
        return (
          <SwipeToDelete
            key={record.id}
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
            {measure || project.noteEnabled ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  if (record.sessionId) {
                    overlay.toast('计时来源请从专注日志管理');
                    return;
                  }
                  if (measure && !record.sessionId) {
                    close();
                    openAmount({
                      project,
                      date,
                      measure,
                      total: state.count,
                      edit: { id: record.id, value: record.valueMinor ?? 1 },
                    });
                    return;
                  }
                  openNoteSheet({ checkinId: record.id, projectName: project.name, date, initial: record.note ?? '' });
                }}
              >
                {row}
              </Pressable>
            ) : (
              row
            )}
          </SwipeToDelete>
        );
      })}
      {reason ? (
        <AppText variant="callout" tone="secondary" align="center" style={styles.reason}>
          {reason}
        </AppText>
      ) : (
        <CandyButton
          label={state.count > 0 ? detailCopy.checkAgain : detailCopy.checkIn}
          sound={false}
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
  record: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.small },
  note: { flex: 1 },
  reason: { paddingVertical: space.md },
});
