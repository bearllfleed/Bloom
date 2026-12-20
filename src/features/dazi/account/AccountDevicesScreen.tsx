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
      setListError(err instanceof Error ? err.message : '刷新设备列表失败，请稍后重试');
    } finally {
      setRefreshing(false);
    }
  }, [state.identity]);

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
      setRevokeError(err instanceof Error ? err.message : '获取验证码失败，请检查邮箱或网络');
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
      overlay.toast(`已退出设备「${label}」的登录`);
    } catch (err) {
      setRevokeError(err instanceof Error ? err.message : '撤销设备失败，请核对验证码后重试');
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
                  <AppText variant="title3">尚未登录搭子账号</AppText>
                  <AppText variant="callout" tone="secondary">
                    请先使用原账号邮箱登录后查看登录设备。
                  </AppText>
                  <CandyButton label="前往账号登录" onPress={() => router.replace('/dazi/account')} />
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
                    label="重试"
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
                      账号：{state.identity.maskedEmail}
                    </AppText>
                    <AppText variant="caption" tone="secondary">
                      当前同步设备：{state.overview?.syncOwnerDevice?.label ?? '暂未指定'}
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
                          二次验证：退出「{targetDevice.label}」
                        </AppText>
                        <CandyButton
                          label="取消"
                          variant="text"
                          size="sm"
                          disabled={revoking}
                          onPress={resetRevokeFlow}
                        />
                      </View>
                      <AppText variant="caption" tone="secondary">
                        请输入当前账号邮箱（{state.identity.maskedEmail}
                        ）获取验证码。确认后该设备会退出登录。若它负责同步，分享将暂停。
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
                        placeholder="确认当前账号邮箱"
                        accessibilityLabel="确认当前账号邮箱"
                      />

                      {!challenge ? (
                        <CandyButton
                          label="获取验证码"
                          loading={revoking}
                          disabled={revoking || !email.trim()}
                          onPress={() => void handleRequestRevokeCode()}
                        />
                      ) : (
                        <View style={styles.stack}>
                          <AppText variant="caption" tone="secondary">
                            若该邮箱与当前账号一致，验证码会写入本机受限测试邮箱文件（不会发送真实邮件或写入日志），有效期至{' '}
                            {formatEpochDateTime(challenge.expiresAt)}（北京时间）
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
                            placeholder="输入验证码"
                            accessibilityLabel="撤销设备验证码"
                            onSubmitEditing={() => void handleConfirmRevoke()}
                          />
                          <CandyButton
                            label="确认退出该设备"
                            variant="danger"
                            loading={revoking}
                            disabled={revoking || !code.trim()}
                            onPress={() => void handleConfirmRevoke()}
                          />
                          <CandyButton
                            label={secondsLeft > 0 ? `${secondsLeft} 秒后可重新获取` : '重新获取验证码'}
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
                        暂无设备记录
                      </AppText>
                      <AppText variant="callout" tone="secondary" align="center">
                        可以下拉或点击下方按钮刷新设备列表。
                      </AppText>
                      <CandyButton
                        label="刷新设备列表"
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
                                      当前设备
                                    </AppText>
                                  </View>
                                ) : null}
                                {isSyncOwner ? (
                                  <View style={[styles.badge, { backgroundColor: colors.accentSofter }]}>
                                    <AppText variant="caption" tone="link">
                                      同步设备
                                    </AppText>
                                  </View>
                                ) : null}
                                {isRevoked ? (
                                  <View style={[styles.badge, { backgroundColor: colors.sunken }]}>
                                    <AppText variant="caption" tone="muted">
                                      已退出
                                    </AppText>
                                  </View>
                                ) : null}
                              </View>

                              <AppText variant="caption" tone="secondary">
                                {formatDevicePlatform(device.platform)} · {formatDeviceRole(device, currentDeviceId)}
                              </AppText>
                              <AppText variant="caption" tone="muted">
                                最近活动：{formatEpochDateTime(device.lastSeenAt)}（北京时间）
                              </AppText>
                              {device.revokedAt ? (
                                <AppText variant="caption" tone="muted">
                                  退出时间：{formatEpochDateTime(device.revokedAt)}（北京时间）
                                </AppText>
                              ) : null}
                            </View>
                          </View>

                          {!isCurrent && !isRevoked ? (
                            <CandyButton
                              label="撤销此设备"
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
