/**
 * 备份与恢复（手绘水彩手账版）：导出 .bloom、从文件恢复、表格、自动快照、备份提醒。
 */
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { backupCopy } from '@/copy/phase2';
import { useT } from '@/i18n';
import { useLiveQuery } from '@/features/common/useLiveQuery';
import { files } from '@/platform/files';
import { backupErrorText, backupService, parseBackup, stageBackup } from '@/services/backupService';
import { overlay } from '@/stores/overlayQueue';
import { usePrefs, type BackupEvery } from '@/stores/prefsStore';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { DotPaper } from '@/ui/components/DotPaper';
import { TopBar } from '@/ui/components/TopBar';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, space } from '@/ui/tokens';
import {
  SketchBox,
  SketchButton,
  SketchRow,
  SketchUnderline,
  useSketchPalette,
} from '@/ui/windowJournal/SketchPrimitives';
import { SpotIllustration } from '@/ui/windowJournal/SpotIllustration';

const INTERVALS: { value: BackupEvery; label: string }[] = [
  { value: 7, label: backupCopy.every7 },
  { value: 14, label: backupCopy.every14 },
  { value: 30, label: backupCopy.every30 },
  { value: 0, label: backupCopy.neverRemind },
];

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function cycleInterval(current: BackupEvery, update: (patch: { backupEveryDays: BackupEvery }) => void) {
  const order: BackupEvery[] = [7, 14, 30, 0];
  const next = order[(order.indexOf(current) + 1) % order.length];
  update({ backupEveryDays: next });
}

export default function BackupScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useT('settings');
  const sketch = useSketchPalette();
  const every = usePrefs((s) => s.backupEveryDays);
  const update = usePrefs((s) => s.update);
  const status = useLiveQuery(() => backupService.status(), [every], ['backup', 'clock']);
  const snapshots = useLiveQuery(() => backupService.snapshots(), [], ['backup']);
  const [pendingRecovery, setPendingRecovery] = useState(() => backupService.hasPendingRecovery());
  const [showSnapshots, setShowSnapshots] = useState(false);
  const [packed, setPacked] = useState<{
    name: string;
    uri: string;
    size: number;
    projects: number;
    checkins: number;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const exportFile = () => {
    setBusy(true);
    try {
      setPacked(backupService.exportFile());
    } catch {
      overlay.toast(backupErrorText('space'));
    } finally {
      setBusy(false);
    }
  };

  const finish = async () => {
    if (!packed) return;
    try {
      await files.share(packed.uri, 'application/zip', backupCopy.share);
      const saved = await overlay.confirm({
        title: t('backup.confirmSavedTitle'),
        message: t('backup.confirmSavedMessage'),
        confirmLabel: t('backup.confirmSavedYes'),
        cancelLabel: t('backup.confirmSavedNo'),
      });
      if (saved) {
        backupService.markExported();
        setPacked(null);
        overlay.toast(backupCopy.saved);
      }
    } catch {
      overlay.toast(backupErrorText('space'));
    }
  };

  const openParsed = (uri: string) => {
    const parsed = parseBackup(uri);
    if (!parsed.ok) {
      overlay.toast(backupErrorText(parsed.error));
      return;
    }
    stageBackup(parsed.parsed);
    router.push('/settings/import');
  };

  const retryPendingRecovery = () => {
    const res = backupService.recoverInterruptedRestore();
    setPendingRecovery(backupService.hasPendingRecovery());
    if (res.status === 'recovered') {
      overlay.toast(res.outcome === 'committed' ? backupCopy.welcome : backupCopy.rolledBackDetail);
    } else if (res.status === 'blocked') {
      overlay.toast(res.message);
    }
  };

  const intervalLabel = INTERVALS.find((item) => item.value === every)?.label ?? backupCopy.every30;

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingBottom: insets.bottom }]}>
      <TopBar title={backupCopy.title} onBack={() => router.back()} />
      <DotPaper>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
          <SketchBox radius={16} seed={160} fill={colors.journalBg} stroke={sketch.inkSoft} style={styles.heroCard}>
            <View style={styles.hero}>
              <SpotIllustration spot="folder" size={92} />
              <AppText variant="title3" align="center">
                {backupCopy.headline}
              </AppText>
              <AppText variant="callout" tone="secondary" align="center">
                {backupCopy.detail}
              </AppText>
              <AppText variant="caption" tone={status.due ? 'warning' : 'secondary'} align="center">
                {status.daysAgo === null ? backupCopy.never : backupCopy.last(status.label)}
              </AppText>
            </View>
          </SketchBox>

          {pendingRecovery ? (
            <SketchBox radius={16} seed={161} style={styles.card}>
              <AppText variant="callout" tone="warning">
                {backupCopy.pendingRecoveryBanner}
              </AppText>
              <CandyButton label={backupCopy.retryRecover} variant="secondary" onPress={retryPendingRecovery} />
            </SketchBox>
          ) : null}

          {packed ? (
            <SketchBox radius={16} seed={162} style={styles.card}>
              <AppText variant="title3">{packed.name}</AppText>
              <AppText variant="caption" tone="secondary">
                {formatSize(packed.size)} · {backupCopy.counts(packed.projects, packed.checkins)}
              </AppText>
              <AppText variant="callout" tone="secondary">
                {t('backup.fileReady')}
              </AppText>
              <SketchButton label={t('backup.saveOrShare')} onPress={() => void finish()} />
              <CandyButton label={backupCopy.cancel} variant="text" onPress={() => setPacked(null)} />
            </SketchBox>
          ) : (
            <>
              <SketchButton label={busy ? backupCopy.packing : backupCopy.export} onPress={exportFile} loading={busy} />
              <CandyButton
                label={backupCopy.restore}
                variant="secondary"
                onPress={() => void files.pick().then((uri) => uri && openParsed(uri))}
              />
            </>
          )}

          <SketchBox radius={16} seed={163} style={styles.listCard}>
            <SketchRow seed={164} icon="export" label={backupCopy.csv} onPress={() => void backupService.exportCsv()} />
            <SketchRow
              seed={165}
              icon="file"
              label={backupCopy.snapshots}
              value={t('backup.snapshotCount', { count: snapshots.length })}
              onPress={() => setShowSnapshots((value) => !value)}
              showDivider
            />
            <SketchRow
              seed={166}
              icon="bell"
              label={backupCopy.reminder}
              value={intervalLabel}
              onPress={() => cycleInterval(every, update)}
              showDivider
            />
          </SketchBox>
          {showSnapshots ? (
            snapshots.length === 0 ? (
              <AppText variant="caption" tone="muted">
                {backupCopy.snapshotEmpty}
              </AppText>
            ) : (
              <SketchBox radius={16} seed={167} style={styles.listCard}>
                {snapshots.map((item, idx) => (
                  <View key={item.file.uri}>
                    {idx > 0 ? (
                      <SketchUnderline dashed seed={170 + idx} strokeWidth={1} style={styles.divider} />
                    ) : null}
                    <Pressable onPress={() => openParsed(item.file.uri)} style={styles.snapshot}>
                      <AppText variant="callout" numberOfLines={1}>
                        {item.file.name.replace('.bloom', '')}
                      </AppText>
                      <AppText variant="caption" tone="secondary">
                        {item.kind === 'preimport' ? backupCopy.preimport : backupCopy.weekly} ·{' '}
                        {formatSize(item.file.size)}
                      </AppText>
                    </Pressable>
                  </View>
                ))}
              </SketchBox>
            )
          ) : null}
        </ScrollView>
      </DotPaper>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { padding: inset.page, gap: space.md, paddingBottom: space.giant },
  heroCard: { padding: 18 },
  card: { padding: 16, gap: space.sm },
  listCard: { paddingVertical: 4 },
  hero: { alignItems: 'center', gap: space.sm },
  divider: { marginHorizontal: 14 },
  snapshot: { paddingHorizontal: 14, paddingVertical: 11, gap: 2 },
});
