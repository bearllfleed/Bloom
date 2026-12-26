/**
 * 搭子账号、提醒偏好与隐私边界页（/dazi/privacy）：
 * - 明确公开汇总与本机私密边界，支持测试身份连接/断开、提醒开关、删除搭子账号（二次确认，绝不删除本机个人记录）。
 */
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { daziTrustCopy } from '@/features/dazi/gate';
import { useT } from '@/i18n';
import { setNestPush, supportsNestPush } from '@/services/dazi/nestNotifications';
import { nestClient } from '@/services/dazi/nestClient';
import { overlay } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { CandySwitch } from '@/ui/components/CandySwitch';
import { DotPaper } from '@/ui/components/DotPaper';
import { StickerCard } from '@/ui/components/StickerCard';
import { TopBar } from '@/ui/components/TopBar';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, space } from '@/ui/tokens';

import { nestCopy } from './copy';
import { NestIdentityCard } from './NestIdentityCard';
import { useNestState } from './useNestClient';

export function NestPrivacyScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useT('dazi');
  const state = useNestState();
  const [busy, setBusy] = useState(false);

  const handleToggleReminders = async (next: boolean) => {
    if (busy || state.offline || !state.connected) return;
    setBusy(true);
    try {
      await nestClient.send({ type: 'preferences', allowReminders: next });
      overlay.toast(next ? t('nest.privacy.remindersEnabled') : t('nest.privacy.remindersDisabled'));
    } catch (err) {
      overlay.toast(err instanceof Error ? err.message : t('nest.privacy.updateFailed'));
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    const confirmed = await overlay.confirm({
      title: state.accountMode ? t('nest.privacy.logoutConfirmTitle') : t('nest.privacy.disconnectConfirmTitle'),
      message: t('nest.privacy.disconnectConfirmMessage'),
      confirmLabel: t('nest.privacy.disconnectConfirmLabel'),
      cancelLabel: t('common.cancel'),
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      await nestClient.disconnect();
      overlay.toast(state.accountMode ? t('nest.privacy.loggedOutToast') : t('nest.privacy.disconnectedToast'));
    } catch {
      overlay.toast(t('nest.privacy.logoutIssueToast'));
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (nestId: string, name: string, rowId?: string) => {
    const confirmed = await overlay.confirm({
      title: rowId ? t('common.stopShare') : t('nest.sheets.leaveTitle', { name }),
      message: rowId ? t('common.stopShareHint') : t('nest.sheets.leaveMessage'),
      confirmLabel: rowId ? t('common.stopShare') : t('nest.sheets.leaveButton'),
      cancelLabel: t('common.cancel'),
      destructive: true,
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      if (rowId) await nestClient.unshare(nestId, rowId);
      else await nestClient.send({ type: 'leave', nestId });
    } catch (err) {
      overlay.toast(
        rowId && nestClient.getState().offline
          ? t('common.pendingWithdrawal')
          : err instanceof Error
            ? err.message
            : t('nest.privacy.deleteFailed'),
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAccount = async () => {
    const confirmed = await overlay.confirm({
      title: t('nest.privacy.deleteTitle'),
      message: [t('nest.privacy.deleteMessage'), t('common.subscriptionIndependent')].join('\n'),
      confirmLabel: t('nest.privacy.deleteConfirmLabel'),
      cancelLabel: t('common.cancel'),
      destructive: true,
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      await nestClient.send({ type: 'deleteAccount' });
      if (!state.accountMode) await nestClient.disconnect();
      overlay.toast(t('nest.privacy.deletedToast'));
      router.replace('/dazi');
    } catch (err) {
      overlay.toast(err instanceof Error ? err.message : t('nest.privacy.deleteFailed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingBottom: insets.bottom }]}>
      <TopBar title={t('nest.privacy.title')} onBack={() => router.back()} />
      <DotPaper>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
          <StickerCard>
            <View style={styles.section}>
              <AppText variant="title3">{t('nest.privacy.boundaryTitle')}</AppText>
              <AppText variant="callout" tone="secondary">
                {daziTrustCopy.localWithDazi}
              </AppText>
              <AppText variant="caption" tone="muted">
                {state.accountMode ? t('nest.privacy.boundaryAccountHint') : nestCopy.connectPrivacy}
              </AppText>
            </View>
          </StickerCard>

          {!state.configured ? (
            <StickerCard>
              <View style={styles.section}>
                <AppText variant="title3">{nestCopy.unconfiguredTitle}</AppText>
                <AppText variant="callout" tone="secondary">
                  {nestCopy.unconfiguredBody}
                </AppText>
              </View>
            </StickerCard>
          ) : !state.connected ? (
            <NestIdentityCard busy={state.busy} error={state.error} />
          ) : (
            <>
              {state.privacyNests?.map((n) => (
                <StickerCard key={n.id}>
                  <View style={styles.section}>
                    <AppText variant="title3">{n.name}</AppText>
                    {n.shares.map((s, i) => (
                      <CandyButton
                        key={s.rowId}
                        label={t('common.stopShare') + ' · ' + (s.name || String(i + 1))}
                        variant="secondary"
                        disabled={busy}
                        onPress={() => void revoke(n.id, n.name, s.rowId)}
                      />
                    ))}
                    <CandyButton
                      label={t('nest.sheets.leaveButton')}
                      variant="danger"
                      disabled={busy || state.offline}
                      onPress={() => void revoke(n.id, n.name)}
                    />
                  </View>
                </StickerCard>
              ))}
              <StickerCard>
                <View style={styles.prefRow}>
                  <View style={styles.prefText}>
                    <AppText variant="body" style={styles.bold}>
                      {t('nest.privacy.allowRemindersLabel')}
                    </AppText>
                    <AppText variant="caption" tone="muted">
                      {nestCopy.reminderPrefHint}
                    </AppText>
                  </View>
                  <CandySwitch
                    value={state.allowReminders}
                    disabled={busy || state.offline || (!!state.accountMode && !state.pro && !state.allowReminders)}
                    accessibilityLabel={t('nest.privacy.allowRemindersLabel')}
                    onValueChange={(next) => void handleToggleReminders(next)}
                  />
                </View>
              </StickerCard>

              {state.accountMode ? (
                <StickerCard>
                  <View style={styles.prefRow}>
                    <View style={styles.prefText}>
                      <AppText variant="body" style={styles.bold}>
                        {t('nest.privacy.pushTitle')}
                      </AppText>
                      <AppText variant="caption" tone="muted">
                        {state.pushAvailable && supportsNestPush
                          ? t('nest.privacy.pushAvailableHint')
                          : t('nest.privacy.pushUnavailableHint')}
                      </AppText>
                    </View>
                    <CandySwitch
                      value={!!state.pushEnabled}
                      accessibilityLabel={t('nest.privacy.pushTitle')}
                      disabled={
                        busy ||
                        state.offline ||
                        (!state.pushEnabled && (!state.pro || !state.pushAvailable || !supportsNestPush))
                      }
                      onValueChange={(next) => {
                        setBusy(true);
                        void setNestPush(next)
                          .then(() =>
                            overlay.toast(
                              next ? t('nest.privacy.pushEnabledToast') : t('nest.privacy.pushDisabledToast'),
                            ),
                          )
                          .catch((e) =>
                            overlay.toast(e instanceof Error ? e.message : t('nest.privacy.pushFailedToast')),
                          )
                          .finally(() => setBusy(false));
                      }}
                    />
                  </View>
                </StickerCard>
              ) : null}
              <StickerCard>
                <View style={styles.section}>
                  <AppText variant="title3">
                    {state.accountMode ? t('nest.privacy.accountStatusTitle') : t('nest.privacy.testIdentityTitle')}
                  </AppText>
                  <AppText variant="callout" tone="secondary">
                    {t('nest.privacy.statusSummary', {
                      status: state.accountMode
                        ? t('nest.privacy.statusSignedIn')
                        : t('nest.privacy.statusTestConnected'),
                      plan: state.pro ? t('nest.privacy.planPro') : t('nest.privacy.planFree'),
                      count: state.privacyNests?.length ?? state.nests.length,
                    })}
                  </AppText>
                  <CandyButton
                    label={state.accountMode ? t('nest.privacy.logoutButton') : t('nest.privacy.disconnectButton')}
                    variant="secondary"
                    disabled={busy}
                    onPress={() => void handleDisconnect()}
                  />
                  <CandyButton
                    label={t('nest.privacy.deleteAccountButton')}
                    variant="danger"
                    loading={busy}
                    disabled={busy || state.offline}
                    onPress={() => void handleDeleteAccount()}
                  />
                </View>
              </StickerCard>
            </>
          )}
        </ScrollView>
      </DotPaper>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scrollContent: {
    padding: inset.page,
    gap: space.md,
    paddingBottom: space.giant,
  },
  section: { gap: space.sm },
  prefRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  prefText: { flex: 1, gap: 4 },
  bold: { fontWeight: '600' },
});
