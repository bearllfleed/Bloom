/**
 * 搭子小窝核心主界面（V2）：
 * - 自带垂直滚动与顶部小窝切换，不含今日顶栏、安全区或底部 Tab，便于嵌入今日页或独立路由复用；
 * - 支持未配置/未连接本机草拟体验（绝不伪造已联网）、空小窝引导、断网横幅与手动/自动刷新（可见 30s，离屏即停）；
 * - 完整支持宠物场景与 3D 渲染桥接、成员筛选、多行进度（含 private 隐藏名称与禁加入）、互动送花/击掌/提醒/鼓励卡、共同回忆与消息收件箱。
 */
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, Pressable, RefreshControl, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';

import type { Nest, NestRow, Participant } from '@/domain/dazi/nest';
import { openNestProjects } from '@/features/dazi/project/NestProjects';
import { clock } from '@/platform/clock';
import { haptics } from '@/platform/haptics';
import { nestClient } from '@/services/dazi/nestClient';
import { overlay } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { StickerCard } from '@/ui/components/StickerCard';
import { RoundIconButton } from '@/ui/components/TopBar';
import { Icon } from '@/ui/icons/Icon';
import { ProjectIcon } from '@/ui/icons/ProjectIcon';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, radius, space } from '@/ui/tokens';

import {
  NEST_REFRESH_INTERVAL_MS,
  companionDaysOf,
  formatParticipantProgress,
  kindIconMeta,
  memberAliasOf,
  nestCopy,
  petSpeciesMeta,
  rowDisplayMeta,
  stageSummaryOf,
} from './copy';
import { useLocalNestDraft } from './localDraft';
import { NestIdentityCard } from './NestIdentityCard';
import {
  openNestInboxSheet,
  openNestInteractSheet,
  openNestInviteSheet,
  openNestJoinSheet,
  openNestLocalDraftSheet,
  openNestManageSheet,
  openNestMembersSheet,
  openNestMemoriesSheet,
  openNestMenuSheet,
} from './NestSheets';
import { MemberAvatar, PetAvatarBadge, PetSceneStage, ReactionGlyph, type NestPetVisualProps } from './PetScene';
import { findRowBinding, useNestState } from './useNestClient';

export { NEST_REFRESH_INTERVAL_MS };

export interface NestHomeProps {
  initialNestId?: string;
  action?: 'menu' | 'inbox';
  actionKey?: number;
  onGoToProject?: (projectId: string) => void;
  /** 从个人项目详情跳转连接时携带的待分享项目 ID */
  pendingShareProjectId?: string;
  /** 预留 3D / 烘焙动效渲染器桥接 */
  renderPetVisual?: (props: NestPetVisualProps) => ReactNode;
}

function sortedParticipants(row: NestRow, me: string): Participant[] {
  return [...row.participants].sort((a, b) => Number(b.memberId === me) - Number(a.memberId === me));
}

export function NestHome({
  initialNestId,
  action,
  actionKey,
  onGoToProject,
  pendingShareProjectId,
  renderPetVisual,
}: NestHomeProps) {
  const router = useRouter();
  const { colors, scheme } = useTheme();
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const state = useNestState();
  const draft = useLocalNestDraft();

  const [selectedNestId, setSelectedNestId] = useState<string | undefined>(initialNestId);
  const [memberFilter, setMemberFilter] = useState<string>('all');
  const [refreshing, setRefreshing] = useState(false);
  const [isFocused, setIsFocused] = useState(true);
  const [isForeground, setIsForeground] = useState(AppState.currentState === 'active');

  const handledActionRef = useRef<{ action?: 'menu' | 'inbox'; actionKey?: number }>({});
  const handledShareProjectRef = useRef<string | undefined>(undefined);
  const focusedRef = useRef(isFocused);
  focusedRef.current = isFocused;

  useEffect(() => {
    if (initialNestId) setSelectedNestId(initialNestId);
  }, [initialNestId]);

  const activeNest: Nest | undefined = useMemo(
    () => state.nests.find((n) => n.id === selectedNestId) ?? state.nests[0],
    [selectedNestId, state.nests],
  );

  useEffect(() => {
    setMemberFilter('all');
  }, [activeNest?.id]);

  useEffect(() => {
    if (memberFilter !== 'all' && activeNest && !activeNest.members.some((m) => m.id === memberFilter)) {
      setMemberFilter('all');
    }
  }, [activeNest, memberFilter]);

  useFocusEffect(
    useCallback(() => {
      setIsFocused(true);
      if (state.connected && !state.offline) {
        void nestClient.refresh().catch(() => {});
      }
      return () => {
        setIsFocused(false);
      };
    }, [state.connected, state.offline]),
  );

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      const foreground = next === 'active';
      setIsForeground(foreground);
      const current = nestClient.getState();
      if (foreground && focusedRef.current && current.connected && !current.offline) {
        void nestClient.refresh().catch(() => {});
      }
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!isFocused || !isForeground || !state.connected || state.offline) return;
    const timer = setInterval(() => {
      void nestClient.refresh().catch(() => {});
    }, NEST_REFRESH_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [isFocused, isForeground, state.connected, state.offline]);

  useEffect(() => {
    if (!pendingShareProjectId || !state.connected) return;
    if (handledShareProjectRef.current === pendingShareProjectId) return;
    handledShareProjectRef.current = pendingShareProjectId;
    openNestProjects({ mode: 'share', projectId: pendingShareProjectId });
  }, [pendingShareProjectId, state.connected]);

  const openCreateRoute = useCallback(() => {
    router.push('/dazi/create');
  }, [router]);

  const openJoinRoute = useCallback(() => {
    if (state.connected) {
      openNestJoinSheet({
        state,
        onJoined: (nestId) => setSelectedNestId(nestId),
      });
      return;
    }
    router.push('/dazi/join');
  }, [router, state]);

  const openPrivacyRoute = useCallback(() => {
    router.push('/dazi/privacy');
  }, [router]);

  useEffect(() => {
    if (!action) return;
    if (handledActionRef.current.action === action && handledActionRef.current.actionKey === actionKey) {
      return;
    }
    handledActionRef.current = { action, actionKey };
    if (action === 'menu') {
      openNestMenuSheet({
        state,
        currentNest: activeNest,
        onOpenCreate: openCreateRoute,
        onOpenJoin: openJoinRoute,
        onOpenPrivacy: openPrivacyRoute,
      });
    } else if (action === 'inbox') {
      openNestInboxSheet({
        state,
        onSelectNest: (nestId) => setSelectedNestId(nestId),
      });
    }
  }, [action, actionKey, activeNest, openCreateRoute, openJoinRoute, openPrivacyRoute, state]);

  const handleManualRefresh = useCallback(async () => {
    if (!state.connected || refreshing) return;
    setRefreshing(true);
    try {
      await nestClient.refresh();
    } catch (err) {
      overlay.toast(err instanceof Error ? err.message : '刷新失败，请稍后重试');
    } finally {
      setRefreshing(false);
    }
  }, [refreshing, state.connected]);

  const openProjectTarget = useCallback(
    (nestId: string, rowId: string) => {
      const binding = findRowBinding(state, nestId, rowId);
      if (binding?.projectId) {
        if (onGoToProject) {
          onGoToProject(binding.projectId);
        } else {
          router.push(`/project/${binding.projectId}`);
        }
        return;
      }
      openNestProjects({ mode: 'manage', nestId, rowId });
    },
    [onGoToProject, router, state],
  );

  const renderStatusBanners = () => (
    <>
      {state.offline ? (
        <View style={[styles.banner, { backgroundColor: colors.card, borderColor: colors.warning }]}>
          <Icon name="alert" size={16} color={colors.warning} />
          <AppText variant="caption" tone="warning" style={styles.bannerText}>
            {nestCopy.offlineBanner}
          </AppText>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="刷新小窝"
            hitSlop={8}
            onPress={() => void handleManualRefresh()}
          >
            <AppText variant="caption" tone="link">
              刷新
            </AppText>
          </Pressable>
        </View>
      ) : null}
      {state.error ? (
        <View style={[styles.banner, { backgroundColor: colors.card, borderColor: colors.danger }]}>
          <Icon name="alert" size={16} color={colors.danger} />
          <AppText variant="caption" tone="danger" style={styles.bannerText}>
            {state.error}
          </AppText>
          {state.connected ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="重试刷新"
              hitSlop={8}
              onPress={() => void handleManualRefresh()}
            >
              <AppText variant="caption" tone="link">
                重试
              </AppText>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </>
  );

  // 未配置服务 或 已配置未连接：可本机体验草拟小窝与宠物，绝不假造已联网
  if (!state.configured || !state.connected) {
    const previewSubtitle = draft.customized ? `本机草拟 · ${draft.name}` : '本机体验 · 点击宠物打个招呼';
    return (
      <ScrollView style={styles.root} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <StickerCard padding={0}>
          <PetSceneStage
            pet={draft.pet}
            petName={draft.petName}
            subtitle={previewSubtitle}
            stage="到家"
            footprints={0}
            action="idle"
            renderPetVisual={renderPetVisual}
            onPetPress={() => overlay.toast(`${draft.petName}${petSpeciesMeta[draft.pet].pettedLine}`)}
          />
          <View style={styles.emptyHeroBody}>
            <AppText variant="title2" align="center">
              {nestCopy.emptyHeroTitle}
            </AppText>
            <AppText variant="callout" tone="secondary" align="center">
              {nestCopy.emptyHeroBody}
            </AppText>
            <CandyButton
              label={draft.customized ? '调整草拟小窝与宠物' : '先在本机草拟小窝'}
              variant="secondary"
              size="md"
              onPress={openNestLocalDraftSheet}
            />
          </View>
        </StickerCard>

        {!state.configured ? (
          <StickerCard>
            <View style={styles.infoStack}>
              <AppText variant="title3">{nestCopy.unconfiguredTitle}</AppText>
              <AppText variant="callout" tone="secondary">
                {nestCopy.unconfiguredBody}
              </AppText>
              <AppText variant="caption" tone="muted">
                {nestCopy.connectPrivacy}
              </AppText>
              <CandyButton label="查看账号与隐私说明" variant="text" size="sm" onPress={openPrivacyRoute} />
            </View>
          </StickerCard>
        ) : (
          <NestIdentityCard busy={state.busy} error={state.error} />
        )}
      </ScrollView>
    );
  }

  // 已连接但还没有任何小窝：空小窝无成员，不展示任何邀请入口或虚构数据
  if (!activeNest) {
    return (
      <ScrollView
        style={styles.root}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void handleManualRefresh()}
            tintColor={colors.accent}
          />
        }
      >
        {renderStatusBanners()}
        <StickerCard padding={0}>
          <PetSceneStage
            pet={draft.pet}
            petName={draft.petName}
            subtitle={draft.customized ? `待创建 · ${draft.name}` : '准备迎接新伙伴'}
            stage="到家"
            footprints={0}
            action="idle"
            renderPetVisual={renderPetVisual}
            onPetPress={() => overlay.toast(`${draft.petName}${petSpeciesMeta[draft.pet].pettedLine}`)}
          />
          <View style={styles.emptyHeroBody}>
            <AppText variant="title2" align="center">
              {nestCopy.emptyHeroTitle}
            </AppText>
            <AppText variant="callout" tone="secondary" align="center">
              {nestCopy.emptyHeroBody}
            </AppText>
            <View style={styles.emptyActions}>
              <CandyButton label="创建搭子" disabled={state.offline} onPress={openCreateRoute} />
              <CandyButton label="输入邀请码" variant="secondary" disabled={state.offline} onPress={openJoinRoute} />
            </View>
          </View>
        </StickerCard>
      </ScrollView>
    );
  }

  const days = companionDaysOf(activeNest.createdAt, clock.now());
  const stage = stageSummaryOf(activeNest.footprints);
  const filteredRows =
    memberFilter === 'all'
      ? activeNest.rows
      : activeNest.rows.filter((row) => row.participants.some((p) => p.memberId === memberFilter));
  const todayStr = clock.today();
  const petAction = activeNest.pawDate === todayStr ? 'pawBump' : 'idle';

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.scrollContent}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => void handleManualRefresh()}
          tintColor={colors.accent}
        />
      }
    >
      {renderStatusBanners()}

      {/* 组切换条 */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
        {state.nests.map((nestItem) => {
          const selected = nestItem.id === activeNest.id;
          return (
            <Pressable
              key={nestItem.id}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              accessibilityLabel={`切换到小窝 ${nestItem.name}`}
              onPress={() => {
                haptics.selection();
                setSelectedNestId(nestItem.id);
              }}
              style={[
                styles.groupChip,
                {
                  backgroundColor: selected ? colors.primary : colors.card,
                  borderColor: selected ? colors.primaryEdge : colors.cardEdge,
                },
              ]}
            >
              <PetAvatarBadge pet={nestItem.pet} size={22} />
              <AppText
                variant="callout"
                color={selected ? colors.onPrimary : colors.text}
                numberOfLines={1}
                style={styles.groupChipText}
              >
                {nestItem.name}
              </AppText>
            </Pressable>
          );
        })}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="创建或加入搭子"
          onPress={() =>
            openNestMenuSheet({
              state,
              currentNest: activeNest,
              onOpenCreate: openCreateRoute,
              onOpenJoin: openJoinRoute,
              onOpenPrivacy: openPrivacyRoute,
            })
          }
          style={[styles.plusChip, { backgroundColor: colors.card, borderColor: colors.cardEdge }]}
        >
          <Icon name="plus" size={18} color={colors.text} />
        </Pressable>
      </ScrollView>

      {/* 有场景的宠物主卡 */}
      <StickerCard padding={0}>
        <PetSceneStage
          pet={activeNest.pet}
          petName={activeNest.petName}
          subtitle={`陪伴第 ${days} 天 · ${stage.name}`}
          stage={stage.name}
          footprints={activeNest.footprints}
          action={petAction}
          renderPetVisual={renderPetVisual}
          onPetPress={() => overlay.toast(`${activeNest.petName}${petSpeciesMeta[activeNest.pet].pettedLine}`)}
          topRight={
            <RoundIconButton
              icon="more"
              label="小窝管理"
              onPress={() =>
                openNestManageSheet({
                  nest: activeNest,
                  state,
                  onFilterMember: (id) => setMemberFilter(id),
                  onOpenPrivacy: openPrivacyRoute,
                })
              }
            />
          }
        />
        <View style={[styles.heroFooter, { borderTopColor: colors.hairline }]}>
          <View style={styles.heroFooterLeft}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="成员管理"
              hitSlop={6}
              onPress={() =>
                openNestMembersSheet({
                  nest: activeNest,
                  offline: state.offline,
                  onFilterMember: (id) => setMemberFilter(id),
                })
              }
              style={styles.avatarCluster}
            >
              {activeNest.members.slice(0, 5).map((member, idx) => (
                <View key={member.id} style={idx > 0 ? styles.avatarOverlap : undefined}>
                  <MemberAvatar memberId={member.id} alias={member.alias} size={30} />
                </View>
              ))}
              {activeNest.members.length > 5 ? (
                <View style={[styles.moreMembersBadge, { backgroundColor: colors.sunken, borderColor: colors.card }]}>
                  <AppText variant="micro" tone="secondary">
                    +{activeNest.members.length - 5}
                  </AppText>
                </View>
              ) : null}
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="邀请朋友"
              hitSlop={8}
              onPress={() => openNestInviteSheet(activeNest, state.offline)}
              style={styles.inviteInlineBtn}
            >
              <Icon name="plus" size={16} color={colors.link} />
              {activeNest.members.length <= 1 ? (
                <AppText variant="callout" tone="link">
                  邀请朋友
                </AppText>
              ) : null}
            </Pressable>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="查看共同回忆"
            hitSlop={8}
            onPress={() => openNestMemoriesSheet(activeNest)}
            style={styles.memoryLinkBtn}
          >
            <ReactionGlyph reaction="paw" size={18} />
            <AppText variant="callout" tone="link">
              共同回忆
            </AppText>
            <Icon name="chevron-right" size={15} color={colors.link} />
          </Pressable>
        </View>
      </StickerCard>

      {/* 今天的坚持标题行 */}
      <View style={styles.sectionHeader}>
        <AppText variant="title3">今天的坚持</AppText>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="添加项目"
          hitSlop={8}
          onPress={() => openNestProjects({ mode: 'add', nestId: activeNest.id })}
          style={styles.addHeaderLink}
        >
          <Icon name="plus" size={15} color={colors.link} />
          <AppText variant="callout" tone="link">
            添加项目
          </AppText>
        </Pressable>
      </View>

      {/* 成员筛选条 */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: memberFilter === 'all' }}
          onPress={() => {
            haptics.selection();
            setMemberFilter('all');
          }}
          style={[
            styles.filterChip,
            {
              backgroundColor: memberFilter === 'all' ? colors.primary : colors.card,
              borderColor: memberFilter === 'all' ? colors.primaryEdge : colors.cardEdge,
            },
          ]}
        >
          <AppText variant="callout" color={memberFilter === 'all' ? colors.onPrimary : colors.text}>
            全部
          </AppText>
        </Pressable>

        {activeNest.members.map((member) => {
          const selected = memberFilter === member.id;
          return (
            <Pressable
              key={member.id}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={`筛选 ${member.alias}`}
              onPress={() => {
                haptics.selection();
                setMemberFilter(member.id);
              }}
              style={[
                styles.filterChip,
                {
                  backgroundColor: selected ? colors.primary : colors.card,
                  borderColor: selected ? colors.primaryEdge : colors.cardEdge,
                },
              ]}
            >
              <MemberAvatar memberId={member.id} alias={member.alias} size={22} />
              <AppText
                variant="callout"
                color={selected ? colors.onPrimary : colors.text}
                numberOfLines={1}
                style={styles.filterChipText}
              >
                {member.alias}
              </AppText>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* 项目多行进度卡片 */}
      {filteredRows.length === 0 ? (
        <StickerCard>
          <View style={styles.emptyRowsBox}>
            <AppText variant="title3" align="center">
              {activeNest.rows.length === 0 ? '还没有分享项目' : '这位搭子还没有分享项目'}
            </AppText>
            <AppText variant="callout" tone="secondary" align="center">
              {activeNest.rows.length === 0
                ? '挑一件今天想坚持的小事，只分享当前进度汇总。'
                : '可以查看小窝全部项目，或添加你自己的项目。'}
            </AppText>
            {activeNest.rows.length === 0 ? (
              <CandyButton
                label="添加我的项目"
                size="md"
                onPress={() => openNestProjects({ mode: 'add', nestId: activeNest.id })}
              />
            ) : (
              <CandyButton label="查看全部项目" variant="secondary" size="md" onPress={() => setMemberFilter('all')} />
            )}
          </View>
        </StickerCard>
      ) : (
        <View style={styles.rowsList}>
          {filteredRows.map((row) => {
            const meta = rowDisplayMeta(row, activeNest.me);
            const iconMeta = kindIconMeta(meta.kind);
            const iconBg = scheme === 'dark' ? iconMeta.tintDark : iconMeta.tintLight;
            const defaultBarColor = scheme === 'dark' ? iconMeta.accentDark : iconMeta.accentLight;
            const privateBarColor = scheme === 'dark' ? '#6CA890' : '#558875';
            const participants = sortedParticipants(row, activeNest.me);

            return (
              <StickerCard key={row.id}>
                <View style={styles.rowCardHeader}>
                  <View style={[styles.kindBadge, { backgroundColor: iconBg }]}>
                    {meta.allPrivate ? (
                      <Icon name="lock" size={18} color={privateBarColor} />
                    ) : (
                      <ProjectIcon id={iconMeta.iconId} size={26} />
                    )}
                  </View>
                  <AppText variant="title3" numberOfLines={1} style={styles.rowCardTitle}>
                    {meta.title}
                  </AppText>
                  <AppText variant="caption" tone="muted">
                    {row.participants.length} 人参与
                  </AppText>
                  {meta.joined ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`管理${meta.title}`}
                      hitSlop={10}
                      onPress={() => openNestProjects({ mode: 'manage', nestId: activeNest.id, rowId: row.id })}
                      style={styles.rowManageBtn}
                    >
                      <Icon name="more" size={18} color={colors.textMuted} />
                    </Pressable>
                  ) : null}
                </View>

                <View style={styles.participantsList}>
                  {participants.map((participant) => {
                    const isMe = participant.memberId === activeNest.me;
                    const alias = isMe ? '我' : memberAliasOf(activeNest, participant.memberId);
                    const pct = Math.max(0, Math.min(100, Math.round(participant.progress?.percent ?? 0)));
                    const progressText = formatParticipantProgress(participant);
                    const isHiddenOther = !isMe && participant.visibility === 'private';
                    const barColor = isHiddenOther ? privateBarColor : defaultBarColor;
                    const stackedProgress =
                      participant.visibility === 'detail' ||
                      progressText.length > 5 ||
                      windowWidth < 350 ||
                      fontScale > 1.15;

                    const actionButton = (
                      <View style={styles.actionGlyph}>
                        {isMe ? (
                          <Icon
                            name={pct >= 100 ? 'check' : 'plus'}
                            size={18}
                            color={pct >= 100 ? colors.success : colors.link}
                          />
                        ) : (
                          <ReactionGlyph reaction="flower" size={20} />
                        )}
                      </View>
                    );

                    return (
                      <Pressable
                        key={participant.memberId}
                        accessibilityRole="button"
                        accessibilityLabel={isMe ? `查看我的项目 ${meta.title}` : `和${alias}互动`}
                        accessibilityValue={{ text: progressText }}
                        accessibilityHint={isMe ? '点击查看或记录个人项目' : '点击发送花朵、击掌或鼓励'}
                        onPress={() => {
                          if (isMe) {
                            openProjectTarget(activeNest.id, row.id);
                          } else {
                            openNestInteractSheet({
                              nest: activeNest,
                              row,
                              participant,
                              offline: state.offline,
                            });
                          }
                        }}
                        style={({ pressed }) => [
                          stackedProgress ? styles.participantRowStacked : styles.participantRow,
                          { opacity: pressed ? 0.72 : 1 },
                        ]}
                      >
                        {stackedProgress ? (
                          <>
                            <View style={styles.participantTopLine}>
                              <View style={styles.participantIdentity}>
                                <MemberAvatar memberId={participant.memberId} alias={alias} size={28} />
                                <AppText variant="callout" numberOfLines={1} style={styles.participantName}>
                                  {alias}
                                </AppText>
                              </View>
                              <View style={styles.participantRight}>
                                <AppText variant="numberS" tone="secondary" style={styles.progressValueStacked}>
                                  {progressText}
                                </AppText>
                                {actionButton}
                              </View>
                            </View>
                            <View style={[styles.progressTrackStacked, { backgroundColor: colors.weak }]}>
                              <View style={[styles.progressFill, { width: `${pct}%`, backgroundColor: barColor }]} />
                            </View>
                          </>
                        ) : (
                          <>
                            <MemberAvatar memberId={participant.memberId} alias={alias} size={28} />
                            <AppText variant="callout" numberOfLines={1} style={styles.participantNameCompact}>
                              {alias}
                            </AppText>
                            <View style={[styles.progressTrack, { backgroundColor: colors.weak }]}>
                              <View style={[styles.progressFill, { width: `${pct}%`, backgroundColor: barColor }]} />
                            </View>
                            <AppText variant="numberS" tone="secondary" style={styles.progressValueCompact}>
                              {progressText}
                            </AppText>
                            {actionButton}
                          </>
                        )}
                      </Pressable>
                    );
                  })}
                </View>

                {!meta.joined && meta.canJoin ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`我也要坚持 ${meta.title}`}
                    onPress={() => openNestProjects({ mode: 'join', nestId: activeNest.id, rowId: row.id })}
                    style={[styles.joinRowBtn, { borderTopColor: colors.hairline }]}
                  >
                    <Icon name="plus" size={16} color={colors.link} />
                    <AppText variant="callout" tone="link">
                      我也要坚持
                    </AppText>
                  </Pressable>
                ) : null}
              </StickerCard>
            );
          })}

          <CandyButton
            label="＋ 添加项目"
            variant="secondary"
            size="md"
            onPress={() => openNestProjects({ mode: 'add', nestId: activeNest.id })}
          />
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scrollContent: {
    paddingHorizontal: inset.page,
    paddingTop: space.sm,
    paddingBottom: space.giant,
    gap: space.md,
  },
  banner: {
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  bannerText: { flex: 1 },
  emptyHeroBody: {
    padding: space.xl,
    gap: space.md,
    alignItems: 'center',
  },
  emptyActions: {
    alignSelf: 'stretch',
    gap: space.sm,
    marginTop: space.xs,
  },
  infoStack: { gap: space.sm },
  chipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingVertical: 2,
  },
  groupChip: {
    minHeight: 38,
    maxWidth: 168,
    borderRadius: radius.pill(38),
    borderWidth: StyleSheet.hairlineWidth,
    paddingLeft: 8,
    paddingRight: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  groupChipText: { flexShrink: 1, fontWeight: '600' },
  plusChip: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroFooter: {
    paddingHorizontal: inset.card,
    paddingVertical: space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  heroFooterLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    flexShrink: 1,
  },
  avatarCluster: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatarOverlap: { marginLeft: -8 },
  moreMembersBadge: {
    marginLeft: -8,
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inviteInlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 36,
    paddingHorizontal: 6,
  },
  memoryLinkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 36,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: space.xs,
  },
  addHeaderLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 36,
  },
  filterChip: {
    minHeight: 36,
    maxWidth: 132,
    borderRadius: radius.pill(36),
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  filterChipText: { flexShrink: 1 },
  emptyRowsBox: {
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.md,
  },
  rowsList: { gap: inset.cardGap },
  rowCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    marginBottom: space.md,
  },
  kindBadge: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowCardTitle: { flex: 1 },
  rowManageBtn: {
    minWidth: 32,
    minHeight: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  participantsList: { gap: space.sm },
  participantRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  participantRowStacked: {
    minHeight: 44,
    paddingVertical: space.xs,
    gap: 6,
  },
  participantTopLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  participantIdentity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    flexShrink: 0,
  },
  participantName: {
    maxWidth: 72,
  },
  participantNameCompact: {
    minWidth: 44,
    maxWidth: 68,
    flexShrink: 0,
  },
  participantRight: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: space.sm,
    minWidth: 0,
  },
  progressTrack: {
    flex: 1,
    minWidth: 48,
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
  },
  progressTrackStacked: {
    marginLeft: 36,
    height: 7,
    borderRadius: 3.5,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 4,
  },
  progressValueCompact: {
    textAlign: 'right',
    flexShrink: 0,
  },
  progressValueStacked: {
    flexShrink: 1,
    textAlign: 'right',
  },
  actionGlyph: {
    width: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  joinRowBtn: {
    marginTop: space.md,
    paddingTop: space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
});
