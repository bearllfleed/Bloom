import { StyleSheet, View } from 'react-native';

import { formatClock, formatMonthDay, formatMonthDayWeekday, localDateFromTimestamp } from '@/domain/date';
import type { CheckinRecord, ProjectEntity } from '@/domain/types';
import { confirmCopy, historyCopy } from '@/copy/project';
import { overlay } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { KeyboardScrollView } from '@/ui/components/KeyboardForm';
import { ProjectBadge } from '@/ui/components/ProjectBadge';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { space } from '@/ui/tokens';

import { deleteRecordWithUndo, recordSummary } from './recordActions';

function DetailRow({ label, value }: { label: string; value: string }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.row, { borderBottomColor: colors.hairline }]}>
      <AppText variant="callout" tone="secondary">
        {label}
      </AppText>
      <AppText variant="callout" align="right" style={styles.value}>
        {value}
      </AppText>
    </View>
  );
}

function RecordDetail({
  record,
  project,
  onClose,
}: {
  record: CheckinRecord;
  project: ProjectEntity;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const actualDate = localDateFromTimestamp(record.checkedAt);
  return (
    <KeyboardScrollView contentContainerStyle={styles.root}>
      <View style={styles.title}>
        <ProjectBadge iconId={project.iconId} name={project.name} colorId={project.colorId} size={74} />
        <View style={styles.summary}>
          <AppText variant="title2">{project.name}</AppText>
          <AppText variant="title3" tone="link">
            {recordSummary(record, project)}
          </AppText>
        </View>
      </View>
      <View>
        <DetailRow label={historyCopy.belongsTo} value={formatMonthDayWeekday(record.date)} />
        <DetailRow
          label={historyCopy.checkedAt}
          value={`${formatMonthDay(actualDate)} ${formatClock(record.checkedAt)}`}
        />
      </View>
      {record.note ? (
        <View style={[styles.noteBox, { backgroundColor: colors.journalBg }]}>
          <AppText variant="callout">{record.note}</AppText>
        </View>
      ) : null}
      <CandyButton
        label={historyCopy.deleteRecord}
        variant="text"
        size="md"
        onPress={async () => {
          const confirmed = await overlay.confirm({
            title: historyCopy.deleteRecordTitle,
            message: historyCopy.deleteRecordMessage(project.name, formatMonthDay(record.date)),
            confirmLabel: confirmCopy.deleteConfirm,
            cancelLabel: confirmCopy.deleteCancel,
            destructive: true,
          });
          if (!confirmed) return;
          onClose();
          deleteRecordWithUndo(record.id);
        }}
      />
    </KeyboardScrollView>
  );
}

export function openRecordDetail(record: CheckinRecord, project: ProjectEntity) {
  overlay.openSheet((close) => <RecordDetail record={record} project={project} onClose={close} />);
}

const styles = StyleSheet.create({
  root: { gap: space.md, paddingBottom: space.sm },
  title: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  summary: { flex: 1, gap: 6 },
  value: { flexShrink: 1, fontVariant: ['tabular-nums'] },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  noteBox: { paddingHorizontal: 14, paddingVertical: 12, borderRadius: 12 },
});
