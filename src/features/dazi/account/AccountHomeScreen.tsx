/**
 * 搭子账号与找回小窝主屏幕（/dazi/account）：
 * - 挂载即幂等调用 accountClient.restore()；
 * - 未登录只展示邮箱验证卡（避免重复说明堆叠），已登录展示一处简短只读说明、原小窝列表与设备入口。
 */
import { type Href, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, RefreshControl, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { RecoveryNest } from '@/domain/dazi/recoveryContract';
import { companionDaysOf, stageSummaryOf } from '@/features/dazi/nest/copy';
import { MemberAvatar, PetAvatarBadge, ReactionGlyph } from '@/features/dazi/nest/PetScene';
import { clock } from '@/platform/clock';
import { overlay } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { DotPaper } from '@/ui/components/DotPaper';
import { KeyboardForm, KeyboardScrollView } from '@/ui/components/KeyboardForm';
import { StickerCard } from '@/ui/components/StickerCard';
import { TopBar } from '@/ui/components/TopBar';
import { Icon } from '@/ui/icons/Icon';
import { Duoduo } from '@/ui/illustrations/Duoduo';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, radius, space } from '@/ui/tokens';

import { AccountAuthCard } from './AccountAuthCard';
import { accountCopy, formatOverviewDeviceRole } from './copy';
import { accountClient, useAccountState } from './useAccountClient';

export interface AccountHomeScreenProps {
  from?: string;
}

function ReadOnlyNestCard({ nest, onPress }: { nest: RecoveryNest; onPress: () => void }) {
  const { colors } = useTheme();
  const days = companionDaysOf(nest.createdAt, clock.now());
  const stage = stageSummaryOf(nest.footprints);
  const meMember = nest.members.find((m) => m.id === nest.me);
  const myRoleLabel = meMember?.owner ? '窝主' : '成员';

  return (
    <StickerCard
      onPress={onPress}
      accessibilityLabel={`查看原小窝 ${nest.name}，${nest.members.length} 名成员，${nest.footprints} 枚脚印，只读`}
      accessibilityHint="进入小窝详情，查看成员、宠物、脚印、互动和进度"
    >
      <View style={styles.nestCard}>
        <View style={styles.nestTopRow}>
          <PetAvatarBadge pet={nest.pet} size={36} />
          <View style={styles.nestTitleCol}>
            <View style={styles.nestNameRow}>
              <AppText variant="title3" numberOfLines={1} style={styles.nestName}>
                {nest.name}
              </AppText>
              <View style={[styles.pill, { backgroundColor: colors.accentSofter }]}>
                <AppText variant="caption" tone="link">
                  只读
                </AppText>
              </View>
            </View>
            <AppText variant="caption" tone="secondary" numberOfLines={2}>
              宠物 {nest.petName} · 陪伴第 {days} 天 · {stage.name}
            </AppText>
          </View>
          <Icon name="chevron-right" size={18} color={colors.textMuted} />
        </View>

        <View style={[styles.nestMetaRow, { borderTopColor: colors.hairline }]}>
          <View style={styles.avatarRow}>
            {nest.members.slice(0, 4).map((m, idx) => (
              <View key={m.id} style={idx > 0 ? styles.avatarOverlap : undefined}>
                <MemberAvatar memberId={m.id} alias={m.alias} size={24} />
              </View>
            ))}
            <AppText variant="caption" tone="secondary" style={styles.memberCountText}>
              {nest.members.length} 人 · 我是{myRoleLabel}
            </AppText>
          </View>

          <View style={styles.nestCounters}>
            <View style={styles.counterItem}>
              <ReactionGlyph reaction="paw" size={15} />
              <AppText variant="caption" tone="secondary">
                {nest.footprints} 脚印
              </AppText>
            </View>
            <AppText variant="caption" tone="muted">
              {nest.rows.length} 项分享 · {nest.messages.length} 条互动
            </AppText>
          </View>
        </View>
      </View>
    </StickerCard>
  );
}

export function AccountHomeScreen({ from }: AccountHomeScreenProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const state = useAccountState();
  const [refreshing, setRefreshing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    void accountClient.restore();
  }, []);

  const handleRetry = useCallback(async () => {
    setActionError(null);
    if (!state.identity) {
      await accountClient.restore();
      return;
    }
    setRefreshing(true);
    try {
      await accountClient.refreshOverview();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '刷新失败，请检查网络后重试');
    } finally {
      setRefreshing(false);
    }
  }, [state.identity]);

  const handleLogout = useCallback(async () => {
    if (loggingOut || state.busy) return;
    const confirmed = await overlay.confirm({
      title: accountCopy.logoutConfirmTitle,
      message: accountCopy.logoutConfirmMessage,
      confirmLabel: '退出登录',
      cancelLabel: '取消',
    });
    if (!confirmed) return;
    setActionError(null);
    setLoggingOut(true);
    try {
      await accountClient.logout();
      overlay.toast('已退出搭子账号，可随时切换其他邮箱');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '退出失败，请重试');
    } finally {
      setLoggingOut(false);
    }
  }, [loggingOut, state.busy]);

  const shownError = actionError ?? state.error;
  const compactButtons = windowWidth < 360;

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingBottom: insets.bottom }]}>
      <TopBar title={accountCopy.title} onBack={() => router.back()} />
      <DotPaper>
        <KeyboardForm>
          <KeyboardScrollView
            contentContainerStyle={styles.scrollContent}
            refreshControl={
              state.configured && state.identity ? (
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={() => void handleRetry()}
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
                  <AppText variant="caption" tone="secondary" align="center">
                    正在检查登录状态，本地记录保持不变。
                  </AppText>
                </View>
              </StickerCard>
            ) : null}

            {!state.restoring && !state.configured ? (
              <StickerCard>
                <View style={styles.stack}>
                  <View style={styles.centerMini}>
                    <Duoduo size={96} mood="happy" />
                  </View>
                  <AppText variant="title3" align="center">
                    {accountCopy.unconfiguredTitle}
                  </AppText>
                  <AppText variant="callout" tone="secondary" align="center">
                    {accountCopy.unconfiguredBody}
                  </AppText>
                  <AppText variant="caption" tone="muted" align="center">
                    {accountCopy.separationNote}
                  </AppText>
                  {from === 'welcome' ? (
                    <View style={styles.actionStack}>
                      <CandyButton
                        label="导入个人备份（.bloom）"
                        variant="secondary"
                        onPress={() => router.push('/settings/backup')}
                      />
                      <CandyButton label="继续单机使用" variant="text" onPress={() => router.back()} />
                    </View>
                  ) : null}
                </View>
              </StickerCard>
            ) : null}

            {shownError && state.configured && (state.identity || state.restoring) ? (
              <StickerCard>
                <View style={styles.errorRow} accessibilityLiveRegion="polite" accessibilityRole="alert">
                  <Icon name="alert" size={18} color={colors.danger} />
                  <View style={styles.errorTextCol}>
                    <AppText variant="callout" tone="danger">
                      {shownError}
                    </AppText>
                    <AppText variant="caption" tone="muted">
                      {accountCopy.offlineRetryHint}
                    </AppText>
                  </View>
                  <CandyButton
                    label="重试"
                    size="sm"
                    variant="secondary"
                    disabled={refreshing || state.busy || state.restoring}
                    onPress={() => void handleRetry()}
                  />
                </View>
              </StickerCard>
            ) : null}

            {state.configured && !state.restoring && !state.identity ? (
              <>
                <AccountAuthCard
                  busy={state.busy}
                  serviceError={shownError}
                  onAuthenticated={() => setActionError(null)}
                />

                {from === 'welcome' ? (
                  <View style={compactButtons ? styles.actionStack : styles.actionRow}>
                    <CandyButton
                      label="导入个人备份（.bloom）"
                      variant="secondary"
                      size="md"
                      style={compactButtons ? undefined : styles.flexButton}
                      onPress={() => router.push('/settings/backup')}
                    />
                    <CandyButton label="继续单机使用" variant="text" size="md" onPress={() => router.back()} />
                  </View>
                ) : null}
              </>
            ) : null}

            {state.configured && state.identity ? (
              <>
                <StickerCard>
                  <View style={styles.stack}>
                    <View style={styles.identityHeader}>
                      <View style={styles.identityCol}>
                        <AppText variant="caption" tone="muted">
                          当前邮箱账号
                        </AppText>
                        <AppText variant="title3" numberOfLines={1}>
                          {state.identity.maskedEmail}
                        </AppText>
                      </View>
                      <View style={[styles.pill, { backgroundColor: colors.accentSofter }]}>
                        <AppText variant="caption" tone="link">
                          {state.overview?.deviceRole === 'sync_owner' ? '同步设备' : '只读'}
                        </AppText>
                      </View>
                    </View>

                    <AppText variant="caption" tone="secondary">
                      设备状态：{state.overview ? formatOverviewDeviceRole(state.overview.deviceRole) : '仅查看'}
                    </AppText>
                    <AppText variant="caption" tone="muted">
                      {state.overview?.deviceRole === 'sync_owner'
                        ? '仅更新你已确认的项目。可在恢复中心管理分享。'
                        : accountCopy.readOnlyShortNote}
                    </AppText>
                    <AppText variant="caption" tone="muted">
                      {accountCopy.separationNote}
                    </AppText>

                    {state.overview?.grants.length ? (
                      <CandyButton
                        label="恢复中心 · 管理项目同步"
                        size="md"
                        onPress={() => router.push('/dazi/recovery' as Href)}
                      />
                    ) : null}
                    <View style={compactButtons ? styles.actionStack : styles.actionRow}>
                      <CandyButton
                        label={`设备列表 (${state.overview?.devices.length ?? 0})`}
                        variant="secondary"
                        size="md"
                        style={compactButtons ? undefined : styles.flexButton}
                        onPress={() => router.push('/dazi/devices')}
                      />
                      <CandyButton
                        label="退出 / 切换账号"
                        variant="text"
                        size="md"
                        loading={loggingOut}
                        disabled={loggingOut || state.busy}
                        onPress={() => void handleLogout()}
                      />
                    </View>
                  </View>
                </StickerCard>

                {!state.overview ? (
                  <StickerCard>
                    <View style={styles.centerBox}>
                      <Duoduo size={88} mood="puzzled" />
                      <AppText variant="title3" align="center">
                        {accountCopy.overviewMissingTitle}
                      </AppText>
                      <AppText variant="callout" tone="secondary" align="center">
                        {accountCopy.overviewMissingBody}
                      </AppText>
                      <CandyButton
                        label="重新加载小窝"
                        size="md"
                        loading={refreshing || state.busy}
                        onPress={() => void handleRetry()}
                      />
                    </View>
                  </StickerCard>
                ) : state.overview.nests.length === 0 ? (
                  <StickerCard>
                    <View style={styles.centerBox}>
                      <Duoduo size={96} mood="happy" />
                      <AppText variant="title3" align="center">
                        {accountCopy.emptyNestsTitle}
                      </AppText>
                      <AppText variant="callout" tone="secondary" align="center">
                        {accountCopy.emptyNestsBody}
                      </AppText>
                      <CandyButton
                        label="刷新小窝"
                        variant="secondary"
                        size="md"
                        loading={refreshing || state.busy}
                        onPress={() => void handleRetry()}
                      />
                    </View>
                  </StickerCard>
                ) : (
                  <View style={styles.nestsSection}>
                    <View style={styles.sectionHeader}>
                      <AppText variant="title3" accessibilityRole="header">
                        找回的小窝（{state.overview.nests.length}）
                      </AppText>
                      <CandyButton
                        label="刷新"
                        variant="text"
                        size="sm"
                        disabled={refreshing || state.busy}
                        onPress={() => void handleRetry()}
                      />
                    </View>
                    {state.overview.nests.map((nest) => (
                      <ReadOnlyNestCard
                        key={nest.id}
                        nest={nest}
                        onPress={() =>
                          router.push({
                            pathname: '/dazi/recovery-nest/[id]',
                            params: { id: nest.id },
                          } as unknown as Href)
                        }
                      />
                    ))}
                  </View>
                )}

                {from === 'welcome' ? (
                  <View style={styles.actionStack}>
                    <CandyButton
                      label="导入个人备份（.bloom）"
                      variant="secondary"
                      onPress={() => router.push('/settings/backup')}
                    />
                    <CandyButton label="返回欢迎页" variant="text" onPress={() => router.back()} />
                  </View>
                ) : null}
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
  centerMini: { alignItems: 'center', paddingVertical: space.xs },
  pill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill(24) },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' },
  errorTextCol: { flex: 1, minWidth: 160, gap: 2 },
  identityHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  identityCol: { flex: 1, gap: 2 },
  actionRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap', marginTop: space.xs },
  actionStack: { gap: space.sm, marginTop: space.xs },
  flexButton: { flex: 1 },
  nestsSection: { gap: space.md },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  nestCard: { gap: space.md },
  nestTopRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  nestTitleCol: { flex: 1, gap: 4 },
  nestNameRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs, flexWrap: 'wrap' },
  nestName: { flexShrink: 1 },
  nestMetaRow: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: space.sm,
    gap: space.sm,
  },
  avatarRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  avatarOverlap: { marginLeft: -6 },
  memberCountText: { marginLeft: space.sm },
  nestCounters: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: space.sm,
  },
  counterItem: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
});
