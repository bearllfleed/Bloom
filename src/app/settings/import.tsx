/**
 * 导入预览：确认后替换本机数据。失败时现有数据不变，可以导出诊断日志。
 */
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { resolveAccountConfig } from '@/services/dazi/accountConfig';
import { backupCopy } from '@/copy/phase2';
import { shareDiagnostics } from '@/platform/diagnostics';
import { backupErrorText, backupService, stagedBackup, type BackupError } from '@/services/backupService';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { DotPaper } from '@/ui/components/DotPaper';
import { StickerCard } from '@/ui/components/StickerCard';
import { TopBar } from '@/ui/components/TopBar';
import { Duoduo } from '@/ui/illustrations/Duoduo';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, space } from '@/ui/tokens';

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
  const [parsed] = useState(() => stagedBackup());
  const [phase, setPhase] = useState<Phase>(parsed ? 'preview' : 'failed');
  const [failureError, setFailureError] = useState<BackupError | null>(parsed ? null : 'corrupt');
  const [message, setMessage] = useState(parsed ? '' : backupErrorText('corrupt'));

  const restore = () => {
    if (!parsed) return;
    setPhase('restoring');
    const result = backupService.restore(parsed.payload, parsed.media);
    if (result.ok) {
      setFailureError(null);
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
        <View style={styles.content}>
          {phase === 'preview' && parsed ? (
            <>
              <StickerCard>
                <AppText variant="title3">{parsed.preview.exportedAt || '备份文件'}</AppText>
                <AppText variant="callout" tone="secondary">
                  {backupCopy.from(parsed.preview.platform)}
                </AppText>
                <AppText variant="body">{backupCopy.counts(parsed.preview.projects, parsed.preview.checkins)}</AppText>
                <AppText variant="caption" tone="secondary">
                  {backupCopy.moods(parsed.preview.moods, parsed.preview.photos)}
                </AppText>
                <AppText variant="caption" tone="secondary">
                  {`徽章 ${parsed.preview.achievements} 枚`}
                </AppText>
              </StickerCard>
              <AppText variant="callout" tone="secondary" align="center">
                {backupCopy.replaceHint}
              </AppText>
              <AppText variant="caption" tone="muted" align="center">
                {backupCopy.autoHint}
              </AppText>
              <AppText variant="caption" tone="muted" align="center">
                备份不含健康快照。恢复后如需继续使用，请重新连接 Apple 健康。
              </AppText>
              <CandyButton label={backupCopy.replace} onPress={restore} />
              <CandyButton label={backupCopy.cancel} variant="text" onPress={() => router.back()} />
            </>
          ) : null}
          {phase === 'restoring' ? (
            <View style={styles.center}>
              <Duoduo size={120} mood="expectant" pose="seed" />
              <AppText variant="title3">{backupCopy.restoring}</AppText>
            </View>
          ) : null}
          {phase === 'done' ? (
            <View style={styles.center}>
              <Duoduo size={140} mood="cheer" pose="wave" />
              <AppText variant="title3" align="center">
                {backupCopy.welcome}
              </AppText>
              {resolveAccountConfig().configured ? (
                <CandyButton
                  variant="secondary"
                  label="找回小窝并核对项目"
                  onPress={() => router.replace('/dazi/account')}
                />
              ) : null}
              <CandyButton label={backupCopy.goSee} onPress={() => router.replace('/')} />
            </View>
          ) : null}
          {phase === 'failed' ? (
            <View style={styles.center}>
              <Duoduo size={120} mood="puzzled" />
              <AppText variant="title3" align="center">
                {failureTitleFor(failureError)}
              </AppText>
              <AppText variant="caption" tone="muted" align="center">
                {message}
              </AppText>
              {canRetryRecover ? <CandyButton label={backupCopy.retryRecover} onPress={retryRecover} /> : null}
              <CandyButton label={backupCopy.logs} variant="secondary" onPress={() => void shareDiagnostics()} />
              <CandyButton label={backupCopy.ok} variant="text" onPress={() => router.back()} />
            </View>
          ) : null}
        </View>
      </DotPaper>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { padding: inset.page, gap: space.md, paddingTop: space.lg },
  center: { alignItems: 'center', gap: space.md, paddingTop: space.xxl },
});
