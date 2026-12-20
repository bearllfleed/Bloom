/**
 * 账号与数据页（我的 → 搭子 → 账号与数据）：
 * - 展示连接状态、待联网撤回队列及重试入口；
 * - 支持断开测试身份码（仅清除内存会话）与删除搭子账号（二次确认，不影响本机个人数据）。
 */
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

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
  const state = useDaziState();
  const [busy, setBusy] = useState(false);

  const handleDisconnect = async () => {
    const ok = await overlay.confirm({
      title: '断开当前测试身份码？',
      message: '将清除本机内存中的测试身份码并退出搭子会话，不删除线上小队，也不影响你的个人记录。',
      confirmLabel: '断开连接',
      cancelLabel: '取消',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await daziClient.disconnect();
      overlay.toast('已断开搭子连接');
      router.replace('/dazi');
    } catch (error) {
      overlay.toast(error instanceof Error ? error.message : '断开失败，请稍后重试');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAccount = async () => {
    const ok = await overlay.confirm({
      title: '删除搭子内测账号？',
      message:
        '将立即退出你参与的所有搭子小队，并删除线上搭子身份与已分享进度。你的本机个人项目、打卡记录与备份完全保留，不受影响。',
      confirmLabel: '确认删除',
      cancelLabel: '取消',
      destructive: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await daziClient.send({ type: 'deleteAccount' });
      await daziClient.disconnect();
      overlay.toast(state.offline ? '已记为待联网删除，连网后将立即提交' : '已删除搭子内测账号，本机个人数据未受影响');
      router.replace('/dazi');
    } catch (error) {
      overlay.toast(error instanceof Error ? error.message : '删除未成功，请稍后重试');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingBottom: insets.bottom }]}>
      <TopBar title={daziCopy.privacyEntry} onBack={() => router.back()} />
      <DotPaper>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
          <StickerCard>
            <View style={styles.section}>
              <AppText variant="title3">数据边界说明</AppText>
              <AppText variant="body" tone="secondary">
                {daziTrustCopy.localWithDazi}
              </AppText>
              <AppText variant="caption" tone="muted">
                搭子会话与待发数据与个人 `.bloom` 备份相互隔离；截图或对方此前已保存的副本无法远程收回。
              </AppText>
            </View>
          </StickerCard>

          <StickerCard>
            <View style={styles.section}>
              <AppText variant="title3">连接与待联网撤回</AppText>
              <AppText variant="body">
                当前状态：
                {!state.configured
                  ? '未配置服务'
                  : !state.connected
                    ? '未连接'
                    : state.offline
                      ? '离线（已保留会话）'
                      : '已连接'}
              </AppText>
              {state.pendingRevocations > 0 ? (
                <>
                  <AppText variant="callout" tone="warning">
                    {daziCopy.pendingRevocationsWarning(state.pendingRevocations)}
                  </AppText>
                  <CandyButton
                    label="立即重试待撤回操作"
                    variant="secondary"
                    size="sm"
                    loading={state.busy}
                    onPress={() => void daziClient.refresh()}
                  />
                </>
              ) : (
                <AppText variant="caption" tone="muted">
                  当前没有待联网确认的撤回操作。
                </AppText>
              )}
            </View>
          </StickerCard>

          {state.connected ? (
            <StickerCard>
              <View style={styles.section}>
                <AppText variant="title3">会话与账号操作</AppText>
                <CandyButton
                  label="断开测试身份码"
                  variant="secondary"
                  disabled={busy}
                  onPress={() => void handleDisconnect()}
                />
                <CandyButton
                  label="删除搭子账号"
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
