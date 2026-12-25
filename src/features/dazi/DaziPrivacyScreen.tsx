/**
 * 账号与数据页（我的 → 搭子 → 账号与数据）：
 * - 展示连接状态、待联网撤回队列及重试入口；
 * - 支持断开测试身份码（仅清除内存会话）与删除搭子账号（二次确认，不影响本机个人数据）。
 */
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useT } from '@/i18n';
import { daziClient } from '@/services/dazi';
import { overlay } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { DotPaper } from '@/ui/components/DotPaper';
import { StickerCard } from '@/ui/components/StickerCard';
import { TopBar } from '@/ui/components/TopBar';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, space } from '@/ui/tokens';

import { daziCopy } from './copy';
import { daziTrustCopy } from './gate';
import { useDaziState } from './useDaziClient';

export function DaziPrivacyScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useT('dazi');
  const state = useDaziState();
  const [busy, setBusy] = useState(false);

  const handleDisconnect = async () => {
    const ok = await overlay.confirm({
      title: t('v1.privacy.disconnectTitle'),
      message: t('v1.privacy.disconnectMessage'),
      confirmLabel: t('v1.privacy.disconnectConfirm'),
      cancelLabel: t('common.cancel'),
    });
    if (!ok) return;
    setBusy(true);
    try {
      await daziClient.disconnect();
      overlay.toast(t('v1.privacy.disconnectedToast'));
      router.replace('/dazi');
    } catch (error) {
      overlay.toast(error instanceof Error ? error.message : t('v1.privacy.disconnectFailed'));
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAccount = async () => {
    const ok = await overlay.confirm({
      title: t('v1.privacy.deleteTitle'),
      message: t('v1.privacy.deleteMessage'),
      confirmLabel: t('v1.privacy.deleteConfirm'),
      cancelLabel: t('common.cancel'),
      destructive: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await daziClient.send({ type: 'deleteAccount' });
      await daziClient.disconnect();
      overlay.toast(state.offline ? t('v1.privacy.deleteOfflineToast') : t('v1.privacy.deleteOnlineToast'));
      router.replace('/dazi');
    } catch (error) {
      overlay.toast(error instanceof Error ? error.message : t('v1.privacy.deleteFailed'));
    } finally {
      setBusy(false);
    }
  };

  const statusText = !state.configured
    ? t('v1.privacy.statusUnconfigured')
    : !state.connected
      ? t('v1.privacy.statusDisconnected')
      : state.offline
        ? t('v1.privacy.statusOffline')
        : t('v1.privacy.statusConnected');

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingBottom: insets.bottom }]}>
      <TopBar title={daziCopy.privacyEntry} onBack={() => router.back()} />
      <DotPaper>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
          <StickerCard>
            <View style={styles.section}>
              <AppText variant="title3">{t('v1.privacy.boundaryTitle')}</AppText>
              <AppText variant="body" tone="secondary">
                {daziTrustCopy.localWithDazi}
              </AppText>
              <AppText variant="caption" tone="muted">
                {t('v1.privacy.boundaryExtra')}
              </AppText>
            </View>
          </StickerCard>

          <StickerCard>
            <View style={styles.section}>
              <AppText variant="title3">{t('v1.privacy.connectionTitle')}</AppText>
              <AppText variant="body">{t('v1.privacy.statusPrefix', { status: statusText })}</AppText>
              {state.pendingRevocations > 0 ? (
                <>
                  <AppText variant="callout" tone="warning">
                    {daziCopy.pendingRevocationsWarning(state.pendingRevocations)}
                  </AppText>
                  <CandyButton
                    label={t('v1.privacy.retryRevocations')}
                    variant="secondary"
                    size="sm"
                    loading={state.busy}
                    onPress={() => void daziClient.refresh()}
                  />
                </>
              ) : (
                <AppText variant="caption" tone="muted">
                  {t('v1.privacy.noPendingRevocations')}
                </AppText>
              )}
            </View>
          </StickerCard>

          {state.connected ? (
            <StickerCard>
              <View style={styles.section}>
                <AppText variant="title3">{t('v1.privacy.actionsTitle')}</AppText>
                <CandyButton
                  label={t('v1.privacy.disconnectButton')}
                  variant="secondary"
                  disabled={busy}
                  onPress={() => void handleDisconnect()}
                />
                <CandyButton
                  label={t('v1.privacy.deleteButton')}
                  variant="danger"
                  disabled={busy}
                  loading={busy}
                  onPress={() => void handleDeleteAccount()}
                />
              </View>
            </StickerCard>
          ) : null}
        </ScrollView>
      </DotPaper>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { padding: inset.page, gap: space.lg, paddingBottom: space.giant },
  section: { gap: space.md },
});
