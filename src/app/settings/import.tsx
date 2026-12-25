/**
 * 导入预览（手绘水彩手账版）：确认后替换本机数据。失败时现有数据不变，可以导出诊断日志。
 */
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { backupCopy } from '@/copy/phase2';
import { useT } from '@/i18n';
import { shareDiagnostics } from '@/platform/diagnostics';
import { feedback } from '@/platform/feedback';
import { backupErrorText, backupService, stagedBackup, type BackupError } from '@/services/backupService';
import { resolveAccountConfig } from '@/services/dazi/accountConfig';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { DotPaper } from '@/ui/components/DotPaper';
import { TopBar } from '@/ui/components/TopBar';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, space } from '@/ui/tokens';
import { SketchBox, SketchButton, SketchUnderline } from '@/ui/windowJournal/SketchPrimitives';
import { SpotIllustration } from '@/ui/windowJournal/SpotIllustration';

type Phase = 'preview' | 'restoring' | 'done' | 'failed';

function failureTitleFor(error: BackupError | null): string {
  switch (error) {
    case 'cleanup':
      return backupCopy.cleanupFailedTitle;
    case 'uncertain':
      return backupCopy.uncertainFailedTitle;
    case 'recoveryPending':
      return backupCopy.recoveryPendingTitle;
    default:
      return backupCopy.failed;
  }
}

export default function ImportScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useT('settings');
  const [parsed] = useState(() => stagedBackup());
  const [local] = useState(() => (parsed ? backupService.localCounts() : null));
  const [phase, setPhase] = useState<Phase>(parsed ? 'preview' : 'failed');
  const [failureError, setFailureError] = useState<BackupError | null>(parsed ? null : 'corrupt');
  const [message, setMessage] = useState(parsed ? '' : backupErrorText('corrupt'));

  const restore = () => {
    if (!parsed) return;
    setPhase('restoring');
    const result = backupService.restore(parsed.payload, parsed.media);
    if (result.ok) {
      setFailureError(null);
      feedback.mutateSuccess();
      setPhase('done');
    } else {
      setFailureError(result.error);
      setMessage(backupErrorText(result.error));
      setPhase('failed');
    }
  };

  const retryRecover = () => {
    const recovered = backupService.recoverInterruptedRestore();
    if (recovered.status === 'recovered') {
      if (recovered.outcome === 'committed') {
        setFailureError(null);
        setPhase('done');
      } else {
        setFailureError(null);
        setMessage(backupCopy.rolledBackDetail);
        setPhase('failed');
      }
      return;
    }
    if (recovered.status === 'blocked') {
      setFailureError(recovered.error);
      setMessage(recovered.message);
      setPhase('failed');
      return;
    }
    setFailureError(null);
    setMessage(backupCopy.rolledBackDetail);
    setPhase('failed');
  };

  const canRetryRecover =
    failureError === 'cleanup' || failureError === 'uncertain' || failureError === 'recoveryPending';

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingBottom: insets.bottom }]}>
      <TopBar title={backupCopy.importTitle} onBack={phase === 'restoring' ? undefined : () => router.back()} />
      <DotPaper>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
          {phase === 'preview' && parsed ? (
            <>
              <SketchBox radius={16} seed={180} style={styles.card}>
                <AppText variant="title3">{parsed.preview.exportedAt || t('backup.backupFileFallback')}</AppText>
                <AppText variant="callout" tone="secondary">
                  {backupCopy.from(parsed.preview.platform)}
                </AppText>
                <View style={styles.tableHead}>
                  {[t('backup.colContent'), t('backup.colLocal'), t('backup.colFile')].map((label) => (
                    <AppText key={label} variant="callout" tone="secondary" style={[styles.flex, styles.bold]}>
                      {label}
                    </AppText>
                  ))}
                </View>
                {(['projects', 'checkins', 'moods', 'photos', 'achievements'] as const).map((k, i) => (
                  <View key={k}>
                    <SketchUnderline dashed seed={181 + i} strokeWidth={1} />
                    <View style={styles.tableRow}>
                      <AppText style={styles.flex}>
                        {
                          [
                            t('backup.rowProjects'),
                            t('backup.rowRecords'),
                            t('backup.rowMoods'),
                            t('backup.rowPhotos'),
                            t('backup.rowAchievements'),
                          ][i]
                        }
                      </AppText>
                      <AppText style={styles.flex}>{local?.[k] ?? '—'}</AppText>
                      <AppText tone="link" style={styles.flex}>
                        {parsed.preview[k]}
                      </AppText>
                    </View>
                  </View>
                ))}
              </SketchBox>
              <AppText variant="callout" tone="secondary" align="center">
                {backupCopy.replaceHint}
              </AppText>
              <AppText variant="caption" tone="muted" align="center">
                {backupCopy.autoHint}
              </AppText>
              <AppText variant="caption" tone="muted" align="center">
                {t('backup.healthNotice')}
              </AppText>
              <SketchButton label={backupCopy.replace} onPress={restore} />
              <CandyButton label={backupCopy.cancel} variant="text" onPress={() => router.back()} />
            </>
          ) : null}
          {phase === 'restoring' ? (
            <View style={styles.center}>
              <SpotIllustration spot="folder" size={120} />
              <AppText variant="title3">{backupCopy.restoring}</AppText>
            </View>
          ) : null}
          {phase === 'done' ? (
            <View style={styles.center}>
              <SpotIllustration spot="folder" size={140} />
              <AppText variant="title3" align="center">
                {backupCopy.welcome}
              </AppText>
              {resolveAccountConfig().configured ? (
                <CandyButton
                  variant="secondary"
                  label={t('backup.recoverNest')}
                  onPress={() => router.replace('/dazi/account')}
                />
              ) : null}
              <View style={styles.fullWidth}>
                <SketchButton label={backupCopy.goSee} onPress={() => router.replace('/')} />
              </View>
            </View>
          ) : null}
          {phase === 'failed' ? (
            <View style={styles.center}>
              <SpotIllustration spot="folder" size={120} />
              <AppText variant="title3" align="center">
                {failureTitleFor(failureError)}
              </AppText>
              <AppText variant="caption" tone="muted" align="center">
                {message}
              </AppText>
              {canRetryRecover ? (
                <View style={styles.fullWidth}>
                  <SketchButton label={backupCopy.retryRecover} onPress={retryRecover} />
                </View>
              ) : null}
              <CandyButton label={backupCopy.logs} variant="secondary" onPress={() => void shareDiagnostics()} />
              <CandyButton label={backupCopy.ok} variant="text" onPress={() => router.back()} />
            </View>
          ) : null}
        </ScrollView>
      </DotPaper>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  fullWidth: { alignSelf: 'stretch' },
  content: { padding: inset.page, gap: space.md, paddingTop: space.lg, paddingBottom: space.giant },
  card: { padding: 16, gap: 6 },
  tableHead: { flexDirection: 'row', marginTop: 10, paddingBottom: 4 },
  tableRow: { flexDirection: 'row', paddingVertical: 8 },
  bold: { fontWeight: '600' },
  center: { alignItems: 'center', gap: space.md, paddingTop: space.xxl },
});
