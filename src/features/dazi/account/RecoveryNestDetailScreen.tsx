/**
 * M1 原小窝只读详情页（/dazi/recovery-nest/[id]）：
 * - 完整展示成员与角色（窝主/成员/我）、宠物场景、脚印与成长阶段、互动消息、按权限裁剪的进度；
 * - 严格只读：paused 行仅显示「暂未更新」，private 行隐藏名称与数值明细，percent 行不显示明细；
 * - 禁止发布、同步、接管、邀请、发送互动或修改小窝。
 */
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  companionDaysOf,
  formatMessageBody,
  kindIconMeta,
  memberAliasOf,
  petSpeciesMeta,
  stageSummaryOf,
} from '@/features/dazi/nest/copy';
import { MemberAvatar, PetSceneStage, ReactionGlyph } from '@/features/dazi/nest/PetScene';
import { clock } from '@/platform/clock';
import { overlay } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { DotPaper } from '@/ui/components/DotPaper';
import { StickerCard } from '@/ui/components/StickerCard';
import { TopBar } from '@/ui/components/TopBar';
import { Icon } from '@/ui/icons/Icon';
import { ProjectIcon } from '@/ui/icons/ProjectIcon';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, radius, space } from '@/ui/tokens';

import { accountCopy, formatRecoveryRowDisplay } from './copy';
import { accountClient, findRecoveryNestById, useAccountState } from './useAccountClient';

export interface RecoveryNestDetailScreenProps {
  nestId?: string;
}

export function RecoveryNestDetailScreen({ nestId }: RecoveryNestDetailScreenProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, scheme } = useTheme();
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const state = useAccountState();
  const [refreshing, setRefreshing] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    void accountClient.restore();
  }, []);

  const nest = findRecoveryNestById(state.overview, nestId);

  const handleRefresh = useCallback(async () => {
    if (!state.identity) {
      await accountClient.restore();
      return;
    }
    setLocalError(null);
    setRefreshing(true);
    try {
      await accountClient.refreshOverview();
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : '刷新小窝详情失败，请稍后重试');
    } finally {
      setRefreshing(false);
    }
  }, [state.identity]);

  const shownError = localError ?? state.error;

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingBottom: insets.bottom }]}>
      <TopBar title={nest?.name ?? accountCopy.nestDetailFallbackTitle} onBack={() => router.back()} />
      <DotPaper>
        <ScrollView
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
                <AppText variant="title3">请先登录搭子账号</AppText>
                <AppText variant="callout" tone="secondary">
                  登录后可只读查看你原来的小窝详情。
                </AppText>
                <CandyButton label="前往登录" onPress={() => router.replace('/dazi/account')} />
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

          {state.configured && state.identity && !state.restoring && !nest ? (
            <StickerCard>
              <View style={styles.centerBox}>
                <AppText variant="title3" align="center">
                  未找到这个原小窝
                </AppText>
                <AppText variant="callout" tone="secondary" align="center">
                  该小窝可能已解散、你已退出，或数据尚未加载完成。
                </AppText>
                <CandyButton
                  label="刷新小窝"
                  variant="secondary"
                  size="md"
                  loading={refreshing}
                  onPress={() => void handleRefresh()}
                />
                <CandyButton label="返回列表" variant="text" size="sm" onPress={() => router.back()} />
              </View>
            </StickerCard>
          ) : null}

          {nest ? (
            <>
              {/* 宠物与共同脚印卡 */}
              <StickerCard padding={0}>
                <PetSceneStage
                  pet={nest.pet}
                  petName={nest.petName}
                  subtitle={`${petSpeciesMeta[nest.pet].species} · 陪伴第 ${companionDaysOf(nest.createdAt, clock.now())} 天 · ${stageSummaryOf(nest.footprints).name}`}
                  stage={stageSummaryOf(nest.footprints).name}
                  footprints={nest.footprints}
                  action={nest.pawDate === clock.today() ? 'pawBump' : 'idle'}
                  onPetPress={() => overlay.toast(`${nest.petName}${petSpeciesMeta[nest.pet].pettedLine}`)}
                />
                <View style={[styles.petFooter, { borderTopColor: colors.hairline }]}>
                  <View style={styles.pawRow}>
                    <ReactionGlyph reaction="paw" size={18} />
                    <AppText variant="callout">
                      共同脚印 {nest.footprints} 枚 · {stageSummaryOf(nest.footprints).name}
                    </AppText>
                  </View>
                  {nest.pawDate ? (
                    <AppText variant="caption" tone="muted">
                      最近同日完成：{nest.pawDate}
                    </AppText>
                  ) : null}
                </View>
              </StickerCard>

              {/* 成员与角色 */}
              <StickerCard>
                <View style={styles.stack}>
                  <AppText variant="title3" accessibilityRole="header">
                    成员与角色（{nest.members.length}）
                  </AppText>
                  <View style={styles.membersList}>
                    {nest.members.map((member) => {
                      const isMe = member.id === nest.me;
                      const roleLabel = member.owner ? '窝主' : '成员';
                      return (
                        <View key={member.id} style={styles.memberRow}>
                          <MemberAvatar memberId={member.id} alias={member.alias} size={30} />
                          <AppText variant="callout" numberOfLines={1} style={styles.flexText}>
                            {member.alias}
                            {isMe ? '（我）' : ''}
                          </AppText>
                          <View
                            style={[
                              styles.rolePill,
                              { backgroundColor: member.owner ? colors.accentSoft : colors.sunken },
                            ]}
                          >
                            <AppText variant="caption" tone={member.owner ? 'link' : 'secondary'}>
                              {roleLabel}
                            </AppText>
                          </View>
                        </View>
                      );
                    })}
                  </View>
                </View>
              </StickerCard>

              {/* 按权限裁剪的分享进度 */}
              <View style={styles.sectionBlock}>
                <AppText variant="title3" accessibilityRole="header">
                  分享进度（只读 · {nest.rows.length} 项）
                </AppText>
                {nest.rows.length === 0 ? (
                  <StickerCard>
                    <AppText variant="callout" tone="secondary" align="center">
                      这个小窝目前还没有分享项目。
                    </AppText>
                  </StickerCard>
                ) : (
                  nest.rows.map((row) => {
                    const display = formatRecoveryRowDisplay(row, nest, state.overview?.grants ?? []);
                    const iconMeta = kindIconMeta(display.kind);
                    const iconBg = scheme === 'dark' ? iconMeta.tintDark : iconMeta.tintLight;
                    const defaultBarColor = scheme === 'dark' ? iconMeta.accentDark : iconMeta.accentLight;
                    const privateBarColor = scheme === 'dark' ? '#6CA890' : '#558875';

                    return (
                      <StickerCard key={row.id}>
                        <View style={styles.rowHeader}>
                          <View style={[styles.kindBadge, { backgroundColor: iconBg }]}>
                            {display.allPrivate ? (
                              <Icon name="lock" size={18} color={privateBarColor} />
                            ) : (
                              <ProjectIcon id={iconMeta.iconId} size={24} />
                            )}
                          </View>
                          <AppText variant="title3" numberOfLines={2} style={styles.flexText}>
                            {display.title}
                          </AppText>
                          <AppText variant="caption" tone="muted">
                            {display.participants.length} 人
                          </AppText>
                        </View>

                        <View style={styles.participantsList}>
                          {display.participants.map((p) => {
                            const barColor = p.isPaused
                              ? colors.weak
                              : p.isHiddenPrivate
                                ? privateBarColor
                                : defaultBarColor;
                            const stacked =
                              p.isDetail || p.progressText.length > 5 || windowWidth < 350 || fontScale > 1.15;

                            return (
                              <View
                                key={p.memberId}
                                accessible
                                accessibilityLabel={`${p.alias}，${p.visibilityLabel}，${p.progressText}`}
                                style={[styles.participantItem, { borderTopColor: colors.hairline }]}
                              >
                                <View style={styles.participantTop}>
                                  <View style={styles.participantLeft}>
                                    <MemberAvatar memberId={p.memberId} alias={p.alias} size={26} />
                                    <AppText variant="callout" numberOfLines={1} style={styles.participantName}>
                                      {p.alias}
                                    </AppText>
                                    <View style={[styles.scopePill, { backgroundColor: colors.sunken }]}>
                                      <AppText variant="caption" tone="muted">
                                        {p.visibilityLabel}
                                      </AppText>
                                    </View>
                                  </View>

                                  {stacked ? null : (
                                    <AppText variant="numberS" tone={p.isPaused ? 'muted' : 'secondary'}>
                                      {p.progressText}
                                    </AppText>
                                  )}
                                </View>

                                {stacked ? (
                                  <AppText variant="numberS" tone={p.isPaused ? 'muted' : 'secondary'}>
                                    {p.progressText}
                                  </AppText>
                                ) : null}

                                <View style={[styles.progressTrack, { backgroundColor: colors.weak }]}>
                                  <View
                                    style={[styles.progressFill, { width: `${p.percent}%`, backgroundColor: barColor }]}
                                  />
                                </View>
                              </View>
                            );
                          })}
                        </View>
                      </StickerCard>
                    );
                  })
                )}
              </View>

              {/* 互动记录（只读） */}
              <StickerCard>
                <View style={styles.stack}>
                  <AppText variant="title3" accessibilityRole="header">
                    收到的互动（{nest.messages.length}）
                  </AppText>
                  {nest.messages.length === 0 ? (
                    <AppText variant="callout" tone="secondary">
                      还没有互动消息。
                    </AppText>
                  ) : (
                    nest.messages.map((msg) => {
                      const sender = msg.from === nest.me ? '我' : memberAliasOf(nest, msg.from);
                      return (
                        <View key={msg.id} style={[styles.messageRow, { borderTopColor: colors.hairline }]}>
                          <ReactionGlyph reaction={msg.reaction} size={22} />
                          <View style={styles.flexText}>
                            <AppText variant="callout">
                              {sender} {formatMessageBody(msg, nest.petName)}
                            </AppText>
                            <AppText variant="caption" tone="muted">
                              {msg.date}
                            </AppText>
                          </View>
                        </View>
                      );
                    })
                  )}
                </View>
              </StickerCard>
            </>
          ) : null}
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
  stack: { gap: space.sm },
  centerBox: { alignItems: 'center', gap: space.sm, paddingVertical: space.md },
  flexText: { flex: 1 },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' },
  petFooter: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: inset.card,
    paddingVertical: space.sm + 2,
    gap: 4,
  },
  pawRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  membersList: { gap: space.sm },
  memberRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  rolePill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill(20) },
  sectionBlock: { gap: space.sm },
  rowHeader: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.xs },
  kindBadge: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  participantsList: { gap: space.xs },
  participantItem: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: space.sm,
    gap: space.xs,
  },
  participantTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  participantLeft: { flexDirection: 'row', alignItems: 'center', gap: space.xs, flex: 1, flexWrap: 'wrap' },
  participantName: { flexShrink: 1 },
  scopePill: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: radius.pill(16) },
  progressTrack: { height: 7, borderRadius: 4, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 4 },
  messageRow: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: space.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
});
