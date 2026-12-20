/**
 * 搭子账号、提醒偏好与隐私边界页（/dazi/privacy）：
 * - 明确公开汇总与本机私密边界，支持测试身份连接/断开、提醒开关、删除搭子账号（二次确认，绝不删除本机个人记录）。
 */
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { daziTrustCopy } from '@/features/dazi/gate';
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
  const state = useNestState();
  const [busy, setBusy] = useState(false);

  const handleToggleReminders = async (next: boolean) => {
    if (busy || state.offline || !state.connected) return;
    setBusy(true);
    try {
      await nestClient.send({ type: 'preferences', allowReminders: next });
      overlay.toast(next ? '已允许搭子发送提醒' : '已关闭搭子提醒');
    } catch (err) {
      overlay.toast(err instanceof Error ? err.message : '更新失败，请稍后重试');
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    const confirmed = await overlay.confirm({
      title: state.accountMode ? '退出搭子账号？' : '断开当前测试身份？',
      message: '断开后本机不再同步搭子小窝；已留在服务器的小窝分享不会自动删除，你的个人项目和记录完全保留在本机。',
      confirmLabel: '断开连接',
      cancelLabel: '取消',
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      await nestClient.disconnect();
      overlay.toast(state.accountMode ? '已退出搭子账号' : '已断开搭子测试身份');
    } catch {
      overlay.toast('退出时遇到问题，请检查设备列表');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAccount = async () => {
    const confirmed = await overlay.confirm({
      title: '删除搭子账号？',
      message: '将从搭子服务器清除你的搭子账号和所有小窝关联，无法撤销。你本机上的个人项目与历史打卡记录会完整保留。',
      confirmLabel: '确认删除搭子账号',
      cancelLabel: '取消',
      destructive: true,
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      await nestClient.send({ type: 'deleteAccount' });
      if (!state.accountMode) await nestClient.disconnect();
      overlay.toast('已删除搭子账号，本机个人记录保留');
      router.replace('/dazi');
    } catch (err) {
      overlay.toast(err instanceof Error ? err.message : '删除失败，请稍后重试');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingBottom: insets.bottom }]}>
      <TopBar title="账号与隐私" onBack={() => router.back()} />
      <DotPaper>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
          <StickerCard>
            <View style={styles.section}>
              <AppText variant="title3">数据与分享边界</AppText>
              <AppText variant="callout" tone="secondary">
                {daziTrustCopy.localWithDazi}
              </AppText>
              <AppText variant="caption" tone="muted">
                {state.accountMode
                  ? '仅当前成员可以看到你确认的汇总。登录其他手机后会自动继续同步。'
                  : nestCopy.connectPrivacy}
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
              <StickerCard>
                <View style={styles.prefRow}>
                  <View style={styles.prefText}>
                    <AppText variant="body" style={styles.bold}>
                      允许搭子提醒我
                    </AppText>
                    <AppText variant="caption" tone="muted">
                      {nestCopy.reminderPrefHint}
                    </AppText>
                  </View>
                  <CandySwitch
                    value={state.allowReminders}
                    disabled={busy || state.offline}
                    accessibilityLabel="允许搭子提醒我"
                    onValueChange={(next) => void handleToggleReminders(next)}
                  />
                </View>
              </StickerCard>

              {state.accountMode ? (
                <StickerCard>
                  <View style={styles.prefRow}>
                    <View style={styles.prefText}>
                      <AppText variant="body" style={styles.bold}>
                        本机互动通知
                      </AppText>
                      <AppText variant="caption" tone="muted">
                        {state.pushAvailable && supportsNestPush
                          ? '只提示有新互动，不显示成员和项目。北京时间 22:00 至次日 08:00 不推送。'
                          : '当前环境暂不支持远程通知，仍可在小窝查看互动。'}
                      </AppText>
                    </View>
                    <CandySwitch
                      value={!!state.pushEnabled}
                      accessibilityLabel="本机互动通知"
                      disabled={
                        busy || state.offline || (!state.pushEnabled && (!state.pushAvailable || !supportsNestPush))
                      }
                      onValueChange={(next) => {
                        setBusy(true);
                        void setNestPush(next)
                          .then(() => overlay.toast(next ? '已开启互动通知' : '已关闭互动通知'))
                          .catch((e) => overlay.toast(e instanceof Error ? e.message : '设置失败'))
                          .finally(() => setBusy(false));
                      }}
                    />
                  </View>
                </StickerCard>
              ) : null}
              <StickerCard>
                <View style={styles.section}>
                  <AppText variant="title3">{state.accountMode ? '搭子账号' : '测试身份状态'}</AppText>
                  <AppText variant="callout" tone="secondary">
                    {state.accountMode ? '已登录' : '当前已连接测试身份 · 模拟权益'} · {state.pro ? 'Pro' : '免费版'} ·
                    小窝数：
                    {state.nests.length}
                  </AppText>
                  <CandyButton
                    label={state.accountMode ? '退出登录' : '断开测试身份'}
                    variant="secondary"
                    disabled={busy}
                    onPress={() => void handleDisconnect()}
                  />
                  <CandyButton
                    label="删除搭子账号"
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
