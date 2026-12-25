/**
 * 搭子账号设备列表与撤销其他设备二次验证页（/dazi/devices）：
 * - 展示当前设备标识、同步设备角色与最近活动时间（不外露内部 deviceId）；
 * - 撤销其他设备需通过同一账号邮箱验证码二次确认，仅让对方退出登录，不改小窝。
 */
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Keyboard, RefreshControl, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { DeviceSummary } from '@/domain/dazi/recoveryContract';
import { useT } from '@/i18n';
import { overlay } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { DotPaper } from '@/ui/components/DotPaper';
import { KeyboardForm, KeyboardScrollView } from '@/ui/components/KeyboardForm';
import { StickerCard } from '@/ui/components/StickerCard';
import { TextField } from '@/ui/components/TextField';
import { TopBar } from '@/ui/components/TopBar';
import { Icon } from '@/ui/icons/Icon';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, radius, space } from '@/ui/tokens';

import {
  CODE_MAX_LENGTH,
  EMAIL_MAX_LENGTH,
  accountCopy,
  formatDevicePlatform,
  formatDeviceRole,
  formatEpochDateTime,
  validateEmail,
  validateVerificationCode,
} from './copy';
import type { CodeChallengeState } from './types';
import { accountClient, useAccountState } from './useAccountClient';

export function AccountDevicesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { t } = useT('dazi');
  const state = useAccountState();

  const [refreshing, setRefreshing] = useState(false);
  const [listError, setListError] = useState<string | null>(null);

  const [targetDevice, setTargetDevice] = useState<DeviceSummary | null>(null);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [challenge, setChallenge] = useState<CodeChallengeState | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [revokeError, setRevokeError] = useState<string | null>(null);
  const [revoking, setRevoking] = useState(false);

  useEffect(() => {
    void accountClient.restore();
  }, []);

  useEffect(() => {
    if (secondsLeft <= 0) return;
    const timer = setInterval(() => {
      setSecondsLeft((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [secondsLeft]);

  const resetRevokeFlow = useCallback(() => {
    setTargetDevice(null);
    setEmail('');
    setCode('');
    setChallenge(null);
    setSecondsLeft(0);
    setRevokeError(null);
  }, []);

  const handleRefresh = useCallback(async () => {
    if (!state.identity) {
      await accountClient.restore();
      return;
    }
    setListError(null);
    setRefreshing(true);
    try {
      await accountClient.refreshOverview();
    } catch (err) {
      setListError(err instanceof Error ? err.message : t('account.devices.refreshFailed'));
    } finally {
      setRefreshing(false);
    }
  }, [state.identity, t]);

  const handleStartRevoke = (device: DeviceSummary) => {
    setTargetDevice(device);
    setEmail('');
    setCode('');
    setChallenge(null);
    setSecondsLeft(0);
    setRevokeError(null);
  };

  const handleRequestRevokeCode = async () => {
    if (!targetDevice || revoking || state.busy || secondsLeft > 0) return;
    const checked = validateEmail(email);
    if (!checked.valid) {
      setRevokeError(checked.error);
      return;
    }
    Keyboard.dismiss();
    setRevokeError(null);
    setRevoking(true);
    try {
      const res = await accountClient.requestCode(checked.email, 'revoke');
      setChallenge({
        challengeId: res.challengeId,
        expiresAt: res.expiresAt,
        email: checked.email,
        purpose: 'revoke',
      });
      setSecondsLeft(Math.max(0, Math.ceil(res.retryAfterSeconds)));
      setCode('');
    } catch (err) {
      setRevokeError(err instanceof Error ? err.message : t('account.devices.requestCodeFailed'));
    } finally {
      setRevoking(false);
    }
  };

  const handleConfirmRevoke = async () => {
    if (!targetDevice || !challenge || revoking || state.busy) return;
    const checkedCode = validateVerificationCode(code);
    if (!checkedCode.valid) {
      setRevokeError(checkedCode.error);
      return;
    }
    Keyboard.dismiss();
    setRevokeError(null);
    setRevoking(true);
    try {
      const label = targetDevice.label;
      await accountClient.revokeDevice(targetDevice.deviceId, challenge.challengeId, checkedCode.code);
      resetRevokeFlow();
      overlay.toast(t('account.devices.revokedToast', { label }));
    } catch (err) {
      setRevokeError(err instanceof Error ? err.message : t('account.devices.revokeFailed'));
    } finally {
      setRevoking(false);
    }
  };

  const currentDeviceId = state.overview?.currentDeviceId ?? state.identity?.deviceId;
  const devices = [...(state.overview?.devices ?? [])].sort(
    (a, b) => Number(b.deviceId === currentDeviceId) - Number(a.deviceId === currentDeviceId),
  );
  const shownError = listError ?? state.error;

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingBottom: insets.bottom }]}>
      <TopBar title={accountCopy.devicesTitle} onBack={() => router.back()} />
      <DotPaper>
        <KeyboardForm>
          <KeyboardScrollView
            contentContainerStyle={styles.scrollContent}
            refreshControl={
              state.configured && state.identity ? (
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={() => void handleRefresh()}
                  tintColor={colors.accent}
                />
              ) : undefined
            }
          >
            {state.restoring && !state.identity ? (
              <StickerCard>
                <View style={styles.centerBox} accessibilityLiveRegion="polite">
                  <ActivityIndicator size="large" color={colors.accent} />
                  <AppText variant="title3" align="center">
                    {accountCopy.restoringLabel}
                  </AppText>
                </View>
              </StickerCard>
            ) : null}

            {!state.restoring && !state.configured ? (
              <StickerCard>
                <View style={styles.stack}>
                  <AppText variant="title3">{accountCopy.unconfiguredTitle}</AppText>
                  <AppText variant="callout" tone="secondary">
                    {accountCopy.unconfiguredBody}
                  </AppText>
                </View>
              </StickerCard>
            ) : null}

            {!state.restoring && state.configured && !state.identity ? (
              <StickerCard>
                <View style={styles.stack}>
                  <AppText variant="title3">{t('account.devices.notLoggedInTitle')}</AppText>
                  <AppText variant="callout" tone="secondary">
                    {t('account.devices.notLoggedInBody')}
                  </AppText>
                  <CandyButton label={t('account.devices.goLogin')} onPress={() => router.replace('/dazi/account')} />
                </View>
              </StickerCard>
            ) : null}

            {shownError && state.configured ? (
              <StickerCard>
                <View style={styles.errorRow} accessibilityLiveRegion="polite" accessibilityRole="alert">
                  <Icon name="alert" size={18} color={colors.danger} />
                  <AppText variant="callout" tone="danger" style={styles.flexText}>
                    {shownError}
                  </AppText>
                  <CandyButton
                    label={t('common.retry')}
                    size="sm"
                    variant="secondary"
                    disabled={refreshing || state.busy}
                    onPress={() => void handleRefresh()}
                  />
                </View>
              </StickerCard>
            ) : null}

            {state.configured && state.identity ? (
              <>
                <StickerCard>
                  <View style={styles.stack}>
                    <AppText variant="callout" style={styles.bold}>
                      {t('account.devices.accountLabel', { email: state.identity.maskedEmail })}
                    </AppText>
                    <AppText variant="caption" tone="secondary">
                      {t('account.devices.currentSyncDevice', {
                        label: state.overview?.syncOwnerDevice?.label ?? t('account.devices.unassignedDevice'),
                      })}
                    </AppText>
                    <AppText variant="caption" tone="muted">
                      {accountCopy.lostDeviceLimitNote}
                    </AppText>
                  </View>
                </StickerCard>

                {targetDevice ? (
                  <StickerCard>
                    <View style={styles.stack}>
                      <View style={styles.revokeHead}>
                        <AppText variant="title3" accessibilityRole="header" style={styles.flexText}>
                          {t('account.devices.revokeTitle', { label: targetDevice.label })}
                        </AppText>
                        <CandyButton
                          label={t('common.cancel')}
                          variant="text"
                          size="sm"
                          disabled={revoking}
                          onPress={resetRevokeFlow}
                        />
                      </View>
                      <AppText variant="caption" tone="secondary">
                        {t('account.devices.revokeHint', { email: state.identity.maskedEmail })}
                      </AppText>

                      <TextField
                        value={email}
                        onChangeText={(text) => {
                          setEmail(text);
                          if (revokeError) setRevokeError(null);
                        }}
                        editable={!revoking && !challenge}
                        maxLength={EMAIL_MAX_LENGTH}
                        countFrom={EMAIL_MAX_LENGTH + 1}
                        keyboardType="email-address"
                        autoCapitalize="none"
                        autoCorrect={false}
                        textContentType="emailAddress"
                        placeholder={t('account.devices.confirmEmailPlaceholder')}
                        accessibilityLabel={t('account.devices.confirmEmailA11y')}
                      />

                      {!challenge ? (
                        <CandyButton
                          label={t('account.authCard.getCode')}
                          loading={revoking}
                          disabled={revoking || !email.trim()}
                          onPress={() => void handleRequestRevokeCode()}
                        />
                      ) : (
                        <View style={styles.stack}>
                          <AppText variant="caption" tone="secondary">
                            {t('account.devices.testMailboxHint', { time: formatEpochDateTime(challenge.expiresAt) })}
                          </AppText>
                          <TextField
                            value={code}
                            onChangeText={(text) => {
                              setCode(text);
                              if (revokeError) setRevokeError(null);
                            }}
                            editable={!revoking}
                            maxLength={CODE_MAX_LENGTH}
                            countFrom={CODE_MAX_LENGTH + 1}
                            keyboardType="number-pad"
                            autoCapitalize="none"
                            autoCorrect={false}
                            textContentType="oneTimeCode"
                            placeholder={t('account.authCard.codePlaceholder')}
                            accessibilityLabel={t('account.devices.revokeCodeA11y')}
                            onSubmitEditing={() => void handleConfirmRevoke()}
                          />
                          <CandyButton
                            label={t('account.devices.confirmRevoke')}
                            variant="danger"
                            loading={revoking}
                            disabled={revoking || !code.trim()}
                            onPress={() => void handleConfirmRevoke()}
                          />
                          <CandyButton
                            label={
                              secondsLeft > 0
                                ? t('account.authCard.resendCountdown', { seconds: secondsLeft })
                                : t('account.authCard.resendCode')
                            }
                            variant="secondary"
                            size="md"
                            disabled={revoking || secondsLeft > 0}
                            onPress={() => void handleRequestRevokeCode()}
                          />
                        </View>
                      )}

                      {revokeError ? (
                        <View
                          accessibilityLiveRegion="polite"
                          accessibilityRole="alert"
                          style={[styles.errorBox, { backgroundColor: colors.sunken, borderColor: colors.danger }]}
                        >
                          <AppText variant="caption" tone="danger">
                            {revokeError}
                          </AppText>
                        </View>
                      ) : null}
                    </View>
                  </StickerCard>
                ) : null}

                {devices.length === 0 ? (
                  <StickerCard>
                    <View style={styles.centerBox}>
                      <AppText variant="title3" align="center">
                        {t('account.devices.emptyTitle')}
                      </AppText>
                      <AppText variant="callout" tone="secondary" align="center">
                        {t('account.devices.emptyBody')}
                      </AppText>
                      <CandyButton
                        label={t('account.devices.refreshButton')}
                        variant="secondary"
                        size="md"
                        loading={refreshing}
                        onPress={() => void handleRefresh()}
                      />
                    </View>
                  </StickerCard>
                ) : (
                  devices.map((device) => {
                    const isCurrent = Boolean(currentDeviceId && device.deviceId === currentDeviceId);
                    const isRevoked = Boolean(device.revokedAt || device.role === 'revoked');
                    const isSyncOwner = device.role === 'sync_owner' && !isRevoked;

                    return (
                      <StickerCard key={device.deviceId}>
                        <View style={styles.deviceCard}>
                          <View style={styles.deviceTop}>
                            <View style={styles.deviceTitleCol}>
                              <View style={styles.badgeWrap}>
                                <AppText variant="title3" numberOfLines={2}>
                                  {device.label}
                                </AppText>
                                {isCurrent ? (
                                  <View style={[styles.badge, { backgroundColor: colors.accentSoft }]}>
                                    <AppText variant="caption" tone="link">
                                      {t('account.devices.badgeCurrent')}
                                    </AppText>
                                  </View>
                                ) : null}
                                {isSyncOwner ? (
                                  <View style={[styles.badge, { backgroundColor: colors.accentSofter }]}>
                                    <AppText variant="caption" tone="link">
                                      {t('account.devices.badgeSync')}
                                    </AppText>
                                  </View>
                                ) : null}
                                {isRevoked ? (
                                  <View style={[styles.badge, { backgroundColor: colors.sunken }]}>
                                    <AppText variant="caption" tone="muted">
                                      {t('account.devices.badgeRevoked')}
                                    </AppText>
                                  </View>
                                ) : null}
                              </View>

                              <AppText variant="caption" tone="secondary">
                                {formatDevicePlatform(device.platform)} · {formatDeviceRole(device, currentDeviceId)}
                              </AppText>
                              <AppText variant="caption" tone="muted">
                                {t('account.devices.lastSeen', { time: formatEpochDateTime(device.lastSeenAt) })}
                              </AppText>
                              {device.revokedAt ? (
                                <AppText variant="caption" tone="muted">
                                  {t('account.devices.revokedAt', { time: formatEpochDateTime(device.revokedAt) })}
                                </AppText>
                              ) : null}
                            </View>
                          </View>

                          {!isCurrent && !isRevoked ? (
                            <CandyButton
                              label={t('account.devices.revokeButton')}
                              variant="danger"
                              size="sm"
                              disabled={revoking || state.busy}
                              onPress={() => handleStartRevoke(device)}
                            />
                          ) : null}
                        </View>
                      </StickerCard>
                    );
                  })
                )}
              </>
            ) : null}
          </KeyboardScrollView>
        </KeyboardForm>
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
  stack: { gap: space.sm },
  centerBox: { alignItems: 'center', gap: space.sm, paddingVertical: space.md },
  bold: { fontWeight: '600' },
  flexText: { flex: 1 },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' },
  errorBox: {
    padding: space.sm,
    borderRadius: radius.small,
    borderWidth: StyleSheet.hairlineWidth,
  },
  revokeHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  deviceCard: { gap: space.sm },
  deviceTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: space.sm },
  deviceTitleCol: { flex: 1, gap: 4 },
  badgeWrap: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.xs },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill(20) },
});
