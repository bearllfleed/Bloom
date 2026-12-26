/**
 * 搭子小窝主界面（窗边日记新版 — docs/window-journal/daily.jpg 右图 & interaction.md 5）：
 * - 未登录/无小窝：通栏窗座插图 + 一起坚持吧 + 邀请朋友 / 我有邀请码 / 已有小窝登录；
 * - 有小窝：窝名（切换、创建或加入）、通栏窗座小猫、同伴天数与共同回忆栏、一起坚持分组列表；
 * - 双人按列对照，点头像给成员互动，点进度查看项目或就该项目互动。
 */
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import {
  ActivityIndicator,
  AppState,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  interpolateColor,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Nest, NestRow, Participant, Reaction } from '@/domain/dazi/nest';
import { openAccountAuthSheet } from '@/features/dazi/account/AccountAuthSheet';
import { openNestProjects } from '@/features/dazi/project/NestProjects';
import { translate, useT } from '@/i18n';
import { clock } from '@/platform/clock';
import { feedback } from '@/platform/feedback';
import { ProButton, nestEntry } from '@/features/membership/entry';
import { nestClient } from '@/services/dazi/nestClient';
import { overlay } from '@/stores/overlayQueue';
import { useTabNavigation } from '@/stores/tabNavigation';
import { AppText } from '@/ui/components/AppText';
import { CountUpText } from '@/ui/components/CountUpText';
import { CandyButton } from '@/ui/components/CandyButton';
import { FadingHorizontalScroll } from '@/ui/components/FadingHorizontalScroll';
import { PetalBurst, type PetalBurstTone } from '@/ui/components/PetalBurst';
import { useUsingNativeTabBar } from '@/ui/components/tabBarMode';
import { Icon } from '@/ui/icons/Icon';
import { useMotionReduced } from '@/ui/motion';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { FLOATING_TAB_BAR_CLEARANCE, inset, radius, screenLayer, space } from '@/ui/tokens';
import { sceneCoverThemeOf, type WindowSceneKind } from '@/ui/windowJournal/assets';
import { GlassGroup, GlassSurface } from '@/ui/windowJournal/GlassSurface';
import { JournalIcon } from '@/ui/windowJournal/NavIcons';
import { SpotIllustration } from '@/ui/windowJournal/SpotIllustration';

import { JournalMembers } from './JournalMembers';
import { InteractivePetStage } from './InteractivePetStage';
import { summarizeNestPetContext } from './petStageConfig';

import {
  NEST_REFRESH_INTERVAL_MS,
  companionDaysOf,
  formatParticipantProgress,
  isDefaultCountUnit,
  kindIconMeta,
  memberAliasOf,
  nestCopy,
  petSpeciesMeta,
  rowDisplayMeta,
  stageSummaryOf,
} from './copy';
import {
  openNestInboxSheet,
  openNestInteractSheet,
  openNestInviteSheet,
  openNestJoinSheet,
  openNestMembersSheet,
  openNestMemories,
  openNestMenuSheet,
  openNestSwitcherSheet,
} from './NestSheets';
import { MemberAvatar, PetSceneStage, type NestPetVisualProps } from './PetScene';
import { findRowBinding, useNestState } from './useNestClient';

export { NEST_REFRESH_INTERVAL_MS };

const NEST_HEADER_EXPANDED = 60;
const NEST_HEADER_COMPACT = 46;

export interface NestHomeProps {
  initialNestId?: string;
  welcome?: boolean;
  action?: 'menu' | 'inbox';
  actionKey?: number;
  onGoToProject?: (projectId: string) => void;
  /** 从个人项目详情跳转时携带的待分享项目 ID */
  pendingShareProjectId?: string;
  /** 是否在底部预留悬浮导航栏空间 */
  inTabBar?: boolean;
  /** 顶部安全区高度（沉浸吸顶与窗景通顶取色使用） */
  topInset?: number;
  /** 在页面内渲染顶部栏（供一级「搭子」页签使用） */
  backButton?: ReactNode;
  showInlineHeader?: boolean;
  hasUnreadMessages?: boolean;
  onPressInbox?: () => void;
  onPressMenu?: () => void;
  /** 预留 3D / 烘焙动效渲染器桥接 */
  renderPetVisual?: (props: NestPetVisualProps) => ReactNode;
}

function sortedParticipants(row: NestRow, me: string): Participant[] {
  return [...row.participants].sort((a, b) => Number(b.memberId === me) - Number(a.memberId === me));
}

export function formatTrackStatus(
  participant: Participant,
  row: NestRow,
): { text: string; pct: number; paused: boolean } {
  const pct = Math.max(0, Math.min(100, Math.round(participant.progress?.percent ?? 0)));
  const paused = participant.syncState === 'paused';
  if (paused) return { text: translate('nest.progress.paused', { ns: 'dazi' }), pct: 0, paused: true };
  if (participant.visibility === 'detail' && participant.progress?.detail) {
    return { text: formatParticipantProgress(participant, row), pct, paused: false };
  }
  if (pct >= 100) return { text: translate('nest.progress.reached', { ns: 'dazi' }), pct: 100, paused: false };
  if (pct === 0) return { text: translate('nest.progress.notCheckedIn', { ns: 'dazi' }), pct: 0, paused: false };
  return { text: `${pct}%`, pct, paused: false };
}

export function NestHome({
  initialNestId,
  welcome,
  action,
  actionKey,
  onGoToProject,
  pendingShareProjectId,
  inTabBar = false,
  topInset = 0,
  backButton,
  showInlineHeader = false,
  hasUnreadMessages = false,
  onPressInbox,
  onPressMenu,
  renderPetVisual,
}: NestHomeProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, scheme } = useTheme();
  const { t } = useT('dazi');
  const usingNativeTabBar = useUsingNativeTabBar();
  const reduced = useMotionReduced();
  const { width, height: screenHeight, fontScale } = useWindowDimensions();
  const sidePad = width < 360 ? inset.compactPage : inset.page;
  const state = useNestState();
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const scrollTopToken = useTabNavigation((s) => s.scrollTopToken.nest);
  const scrollY = useSharedValue(0);
  const titleWidth = useSharedValue(0);
  const handleScroll = useAnimatedScrollHandler({
    onScroll: (event) => {
      scrollY.value = event.contentOffset.y;
    },
  });

  const [selectedNestId, setSelectedNestId] = useState<string | undefined>(initialNestId);
  const [memberFilter, setMemberFilter] = useState<string>('all');
  const [refreshing, setRefreshing] = useState(false);
  const [stageLocked, setStageLocked] = useState(false);
  const [joiningRowId, setJoiningRowId] = useState<string | null>(null);
  const [shareToggle, setShareToggle] = useState<{ nestId: string; open: boolean } | null>(null);
  const [burstEvent, setBurstEvent] = useState<{ key: string; seq: number; tone: PetalBurstTone } | null>(null);
  const burstDelayRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const triggerRowBurst = useCallback((key: string, tone: PetalBurstTone, delayMs = 0) => {
    if (burstDelayRef.current) {
      clearTimeout(burstDelayRef.current);
      burstDelayRef.current = null;
    }
    if (delayMs > 0) {
      burstDelayRef.current = setTimeout(() => {
        burstDelayRef.current = null;
        setBurstEvent((prev) => ({ key, seq: (prev?.seq ?? 0) + 1, tone }));
      }, delayMs);
      return;
    }
    setBurstEvent((prev) => ({ key, seq: (prev?.seq ?? 0) + 1, tone }));
  }, []);
  useEffect(
    () => () => {
      if (burstDelayRef.current) clearTimeout(burstDelayRef.current);
    },
    [],
  );
  const [welcomeKey, setWelcomeKey] = useState(welcome ? 1 : 0);
  const [clapKey, setClapKey] = useState(0);
  const [highlight, setHighlight] = useState<{ nestId: string; rowId: string } | null>(null);
  const selectedRow = useRef<ComponentRef<typeof View>>(null);
  const showInboxRow = useCallback((nestId: string, rowId?: string) => {
    setMemberFilter('all');
    setShareToggle(rowId ? { nestId, open: true } : null);
    setSelectedNestId(nestId);
    setHighlight(rowId ? { nestId, rowId } : null);
  }, []);
  useEffect(() => {
    if (!highlight) return;
    const frame = requestAnimationFrame(() => {
      const scroll = scrollRef.current;
      if (!scroll) return;
      const inner = scroll.getInnerViewNode();
      if (inner == null) return;
      selectedRow.current?.measureLayout(
        inner,
        (_, y) => scroll.scrollTo({ y: Math.max(0, y - 90), animated: !reduced }),
        () => {},
      );
    });
    const timer = setTimeout(() => setHighlight(null), 1800);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [highlight, reduced]);
  const [flowerKey, setFlowerKey] = useState(0);

  const handledActionRef = useRef<{ action?: 'menu' | 'inbox'; actionKey?: number }>({});
  const handledShareProjectRef = useRef<string | undefined>(undefined);
  const prevMemberCountRef = useRef<number | null>(null);
  const prevFlowerCountRef = useRef<number | null>(null);
  const focusedRef = useRef(false);
  const foregroundRef = useRef(AppState.currentState === 'active');
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastFocusRefreshAtRef = useRef(Number.NEGATIVE_INFINITY);

  const mountedScrollTop = useRef(scrollTopToken);
  useEffect(() => {
    if (mountedScrollTop.current === scrollTopToken) return;
    mountedScrollTop.current = scrollTopToken;
    scrollRef.current?.scrollTo({ y: 0, animated: !reduced });
  }, [reduced, scrollTopToken]);

  useEffect(() => {
    if (initialNestId) setSelectedNestId(initialNestId);
  }, [initialNestId]);

  const activeNest: Nest | undefined = useMemo(
    () => state.nests.find((n) => n.id === selectedNestId) ?? state.nests[0],
    [selectedNestId, state.nests],
  );
  const sceneKind: WindowSceneKind = activeNest?.pet === 'dog' ? 'dog' : 'nest';
  const coverTone = sceneCoverThemeOf(sceneKind, scheme);

  const stickyHeaderBgStyle = useAnimatedStyle(() => {
    const progress = interpolate(scrollY.value, [0, 140], [0, 1], Extrapolation.CLAMP);
    return {
      backgroundColor: interpolateColor(progress, [0, 1], [coverTone.topTint, colors.background]),
    };
  });

  const stickyHeaderRowStyle = useAnimatedStyle(() => ({
    height: interpolate(scrollY.value, [0, 56], [NEST_HEADER_EXPANDED, NEST_HEADER_COMPACT], Extrapolation.CLAMP),
  }));

  const stickyTitleStyle = useAnimatedStyle(() => {
    if (reduced) {
      return { transform: [{ translateX: 0 }, { scale: 1 }] };
    }
    const scale = interpolate(scrollY.value, [-72, 0, 56], [1.05, 1, 0.85], Extrapolation.CLAMP);
    const translateX = -((1 - scale) * titleWidth.value) / 2;
    return {
      transform: [{ translateX }, { scale }],
    };
  });

  const stickyHairlineStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [105, 145], [0, 1], Extrapolation.CLAMP),
  }));

  const activeNestIdRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (activeNestIdRef.current !== activeNest?.id) {
      activeNestIdRef.current = activeNest?.id;
      setMemberFilter('all');
      setStageLocked(false);
      prevMemberCountRef.current = activeNest?.members.length ?? null;
      prevFlowerCountRef.current = activeNest
        ? activeNest.messages.filter((m) => m.reaction === 'flower' && m.from !== activeNest.me).length
        : null;
    }
  }, [activeNest]);

  useEffect(() => {
    if (!activeNest) return;
    const count = activeNest.members.length;
    if (prevMemberCountRef.current !== null && count > prevMemberCountRef.current) {
      setWelcomeKey((k) => k + 1);
    }
    prevMemberCountRef.current = count;

    const flowers = activeNest.messages.filter((m) => m.reaction === 'flower' && m.from !== activeNest.me).length;
    if (prevFlowerCountRef.current !== null && flowers > prevFlowerCountRef.current) {
      setFlowerKey((k) => k + 1);
    }
    prevFlowerCountRef.current = flowers;
  }, [activeNest]);

  useEffect(() => {
    if (memberFilter !== 'all' && activeNest && !activeNest.members.some((m) => m.id === memberFilter)) {
      setMemberFilter('all');
    }
  }, [activeNest, memberFilter]);

  const syncPolling = useCallback(() => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    const current = nestClient.getState();
    if (!focusedRef.current || !foregroundRef.current || !current.connected || current.offline) return;
    pollTimerRef.current = setInterval(() => {
      void nestClient.refresh().catch(() => {});
    }, NEST_REFRESH_INTERVAL_MS);
  }, []);

  useFocusEffect(
    useCallback(() => {
      focusedRef.current = true;
      syncPolling();
      const now = clock.now();
      if (state.connected && !state.offline && now - lastFocusRefreshAtRef.current >= 5000) {
        lastFocusRefreshAtRef.current = now;
        void nestClient.refresh().catch(() => {});
      }
      return () => {
        focusedRef.current = false;
        syncPolling();
      };
    }, [state.connected, state.offline, syncPolling]),
  );

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      const foreground = next === 'active';
      foregroundRef.current = foreground;
      syncPolling();
      const current = nestClient.getState();
      if (foreground && focusedRef.current && current.connected && !current.offline) {
        lastFocusRefreshAtRef.current = clock.now();
        void nestClient.refresh().catch(() => {});
      }
    });
    return () => {
      sub.remove();
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, [syncPolling]);

  useEffect(() => {
    if (!pendingShareProjectId || !state.connected) return;
    if (handledShareProjectRef.current === pendingShareProjectId) return;
    handledShareProjectRef.current = pendingShareProjectId;
    openNestProjects({ mode: 'share', projectId: pendingShareProjectId });
  }, [pendingShareProjectId, state.connected]);

  const openCreateRoute = useCallback(() => {
    const current = nestClient.getState();
    if (!current.connected) {
      if (!current.configured) {
        overlay.toast(nestCopy.unconfiguredBody);
        return;
      }
      if (current.accountMode) {
        openAccountAuthSheet({
          title: t('nest.home.authToCreate'),
          onAuthenticated: () => {
            router.push(
              pendingShareProjectId
                ? { pathname: '/dazi/create', params: { projectId: pendingShareProjectId } }
                : '/dazi/create',
            );
          },
        });
        return;
      }
    }
    router.push(
      pendingShareProjectId
        ? { pathname: '/dazi/create', params: { projectId: pendingShareProjectId } }
        : '/dazi/create',
    );
  }, [pendingShareProjectId, router, t]);

  const openJoinRoute = useCallback(() => {
    const current = nestClient.getState();
    if (!current.connected) {
      if (!current.configured) {
        overlay.toast(nestCopy.unconfiguredBody);
        return;
      }
      if (current.accountMode) {
        openAccountAuthSheet({
          title: t('nest.home.authToJoin'),
          onAuthenticated: () => {
            openNestJoinSheet({
              state: nestClient.getState(),
              onJoined: (nestId) => {
                setSelectedNestId(nestId);
                setWelcomeKey((k) => k + 1);
              },
            });
          },
        });
        return;
      }
      router.push('/dazi/join');
      return;
    }
    openNestJoinSheet({
      state: current,
      onJoined: (nestId) => {
        setSelectedNestId(nestId);
        setWelcomeKey((k) => k + 1);
      },
    });
  }, [router, t]);

  useEffect(() => {
    if (!action) return;
    if (action === 'inbox' && state.accountMode && nestClient.getState().busy) return;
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
        onFilterMember: (id) => setMemberFilter(id),
      });
    } else if (action === 'inbox') {
      openNestInboxSheet({
        state,
        onSelectNest: showInboxRow,
      });
    }
  }, [action, actionKey, activeNest, openCreateRoute, openJoinRoute, showInboxRow, state]);

  const handleManualRefresh = useCallback(async () => {
    if (!state.connected || refreshing) return;
    setRefreshing(true);
    try {
      await nestClient.refresh();
    } catch (err) {
      overlay.toast(err instanceof Error ? err.message : t('nest.home.refreshFailed'));
    } finally {
      setRefreshing(false);
    }
  }, [refreshing, state.connected, t]);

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

  const handleDirectJoinRow = useCallback(
    async (nestId: string, rowId: string) => {
      const hasPending = Boolean(nestClient.pendingJoinFor?.(nestId, rowId));
      if (joiningRowId || (state.offline && !hasPending)) {
        if (state.offline && !hasPending) overlay.toast(t('nest.home.offlineJoinRow'));
        return;
      }
      if (!nestClient.joinRow) {
        openNestProjects({ mode: 'join', nestId, rowId });
        return;
      }
      setJoiningRowId(rowId);
      try {
        await nestClient.joinRow(nestId, rowId);
        feedback.mutateSuccess();
        overlay.toast(t('nest.home.joinedRowToast'));
      } catch (err) {
        feedback.error(`nest-join:${rowId}`);
        overlay.toast(err instanceof Error ? err.message : t('nest.home.joinRowFailed'));
      } finally {
        setJoiningRowId(null);
      }
    },
    [joiningRowId, state.offline, t],
  );

  function celebrate(reaction: Reaction, key?: string) {
    if (reaction === 'highFive') setClapKey((k) => k + 1);
    if (reaction === 'flower') setFlowerKey((k) => k + 1);
    if (key && (reaction === 'highFive' || reaction === 'flower' || reaction === 'encourage')) {
      triggerRowBurst(key, reaction === 'encourage' ? 'moss' : 'petal', 140);
    }
  }

  const handlePetPress = useCallback(
    (petName: string, species: 'cat' | 'dog') => {
      feedback.petAnimal();
      overlay.toast(t('petStage.stage.bubbleAction', { petName, line: petSpeciesMeta[species].pettedLine }), {
        durationMs: 2200,
      });
    },
    [t],
  );

  const bottomPad = inTabBar
    ? usingNativeTabBar
      ? Math.max(insets.bottom + 24, 108)
      : Math.max(insets.bottom, 8) + FLOATING_TAB_BAR_CLEARANCE + 16
    : Math.max(insets.bottom, 16) + space.giant;

  const renderStatusBanners = () => (
    <>
      {state.offline ? (
        <View
          style={[
            styles.banner,
            { marginHorizontal: sidePad, backgroundColor: colors.card, borderColor: colors.warning },
          ]}
        >
          <Icon name="alert" size={16} color={colors.warning} />
          <AppText variant="caption" tone="warning" style={styles.bannerText}>
            {nestCopy.offlineBanner}
          </AppText>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('nest.home.refreshNestA11y')}
            hitSlop={8}
            onPress={() => void handleManualRefresh()}
          >
            <AppText variant="caption" tone="link">
              {t('common.refresh')}
            </AppText>
          </Pressable>
        </View>
      ) : null}
      {state.error ? (
        <View
          style={[
            styles.banner,
            { marginHorizontal: sidePad, backgroundColor: colors.card, borderColor: colors.danger },
          ]}
        >
          <Icon name="alert" size={16} color={colors.danger} />
          <AppText variant="caption" tone="danger" style={styles.bannerText}>
            {state.error}
          </AppText>
          {state.connected ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('nest.home.retryRefreshA11y')}
              hitSlop={8}
              onPress={() => void handleManualRefresh()}
            >
              <AppText variant="caption" tone="link">
                {t('common.retry')}
              </AppText>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </>
  );

  // 未登录或无小窝：通栏暖窗座 + 极简入口
  if (!state.connected || !activeNest) {
    return (
      <ScrollView
        ref={scrollRef}
        style={styles.root}
        contentContainerStyle={{ paddingTop: topInset, paddingBottom: bottomPad }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          state.connected ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void handleManualRefresh()}
              tintColor={colors.accent}
            />
          ) : undefined
        }
      >
        {showInlineHeader ? (
          <View style={[styles.topHeader, { paddingHorizontal: sidePad }]}>
            {backButton}
            <AppText style={styles.nestTitle} variant="title1" accessibilityRole="header">
              {nestCopy.title}
            </AppText>
          </View>
        ) : null}

        {state.connected ? renderStatusBanners() : null}

        {renderPetVisual ? (
          <PetSceneStage
            pet="cat"
            petName={petSpeciesMeta.cat.defaultName}
            subtitle=""
            stage={t('stages.0')}
            footprints={0}
            action="idle"
            renderPetVisual={renderPetVisual}
            onPetPress={() => handlePetPress(petSpeciesMeta.cat.defaultName, 'cat')}
          />
        ) : (
          <View style={{ alignSelf: 'center', marginTop: 10 }}>
            <SpotIllustration spot="chair" size={195} />
            <View style={{ position: 'absolute', right: 10, bottom: 14 }}>
              <SpotIllustration spot="letter" size={58} />
            </View>
          </View>
        )}

        <View style={[styles.emptyHeroBody, { paddingHorizontal: sidePad }]}>
          <AppText variant="title2" align="center">
            {nestCopy.emptyHeroTitle}
          </AppText>
          <AppText variant="callout" tone="secondary" align="center">
            {nestCopy.emptyHeroBody}
          </AppText>
          {state.accountMode && !state.pro ? (
            <AppText variant="callout" tone="secondary" align="center">
              {t('common.proRequired')}
            </AppText>
          ) : null}
          <View style={styles.emptyActions}>
            {state.accountMode && state.connected && !state.pro ? (
              <>
                <ProButton entry={nestEntry('nest', nestClient)} />
                <CandyButton
                  variant="text"
                  label={t('nest.privacy.title')}
                  onPress={() => router.push('/dazi/privacy')}
                />
              </>
            ) : (
              <CandyButton
                label={t('nest.home.inviteFriends')}
                disabled={state.connected && state.offline}
                onPress={openCreateRoute}
              />
            )}
            <CandyButton
              label={t('nest.home.haveInviteCode')}
              variant="secondary"
              disabled={state.connected && state.offline}
              onPress={openJoinRoute}
            />
            {!state.connected && state.configured && state.accountMode ? (
              <CandyButton
                label={t('nest.home.alreadyHaveNest')}
                variant="text"
                size="sm"
                onPress={() => openAccountAuthSheet({ title: t('account.authSheet.defaultTitle') })}
              />
            ) : null}
          </View>
        </View>
      </ScrollView>
    );
  }

  const isOwner = Boolean(activeNest.members.find((m) => m.id === activeNest.me)?.owner);
  const days = companionDaysOf(activeNest.createdAt, clock.now());
  const stage = stageSummaryOf(activeNest.footprints);
  const showFilter = activeNest.members.length >= 3;
  const filteredRows =
    !showFilter || memberFilter === 'all'
      ? activeNest.rows
      : activeNest.rows.filter((row) => row.participants.some((p) => p.memberId === memberFilter));
  const todayStr = clock.today();
  const petAction = activeNest.pawDate === todayStr ? 'pawBump' : 'idle';
  const hasPausedOwnShare =
    state.accountMode &&
    activeNest.rows.some((r) => r.participants.some((p) => p.memberId === activeNest.me && p.syncState === 'paused'));

  const handleOpenInbox = () => {
    if (onPressInbox) onPressInbox();
    else openNestInboxSheet({ state, onSelectNest: showInboxRow });
  };

  const handleOpenMenu = () => {
    if (onPressMenu) onPressMenu();
    else {
      openNestMenuSheet({
        state,
        currentNest: activeNest,
        onOpenCreate: openCreateRoute,
        onOpenJoin: openJoinRoute,
        onFilterMember: (id) => setMemberFilter(id),
      });
    }
  };

  const topBleed = topInset + NEST_HEADER_EXPANDED;
  const sceneHeight = Math.round(Math.min(width * 0.46, screenHeight * 0.23, 194));
  const partner = activeNest.members.find((m) => m.id !== activeNest.me && (!showFilter || m.id === memberFilter));
  const stackRows = width < 355 || fontScale > 1.2;
  const joined = filteredRows.filter((row) => row.participants.some((p) => p.memberId === activeNest.me));
  const together = joined.filter((row) => row.participants.length > 1);
  const solo = joined.filter((row) => row.participants.length === 1);
  const shared = filteredRows.filter((row) => !row.participants.some((p) => p.memberId === activeNest.me));
  const expanded = shareToggle?.nestId === activeNest.id ? shareToggle.open : !joined.length;
  const switchMember = () =>
    openNestMembersSheet({ nest: activeNest, offline: state.offline, onFilterMember: setMemberFilter });
  const currentHour = new Date(clock.now()).getHours();
  const petSituation = summarizeNestPetContext(activeNest, {
    hour: currentHour,
    todayStr,
    hasUnreadMessages,
  });
  const renderRow = (row: NestRow) => {
    const meta = rowDisplayMeta(row, activeNest.me);
    const participants = sortedParticipants(row, activeNest.me).filter(
      (p) => !partner || !showFilter || p.memberId === activeNest.me || p.memberId === partner.id,
    );
    const mine = participants.find((p) => p.memberId === activeNest.me);
    const other = participants.find((p) => p.memberId !== activeNest.me);
    const comparing = !!(
      partner &&
      mine &&
      other &&
      !stackRows &&
      participants.every((p) => (p.progress?.detail?.unit.length ?? 0) <= 4)
    );
    const detail = mine?.visibility === 'detail' ? mine.progress?.detail : undefined;
    const theirs = other?.visibility === 'detail' ? other.progress?.detail : undefined;
    const common =
      comparing &&
      detail &&
      theirs &&
      detail.target === theirs.target &&
      detail.unit === theirs.unit &&
      mine?.syncState !== 'paused' &&
      other?.syncState !== 'paused'
        ? detail
        : undefined;
    const rule = row.template?.rule;
    const period = !rule
      ? t('nest.home.periodGoal')
      : rule.kind.startsWith('weekly')
        ? t('nest.home.periodWeekly')
        : rule.kind.startsWith('monthly')
          ? t('nest.home.periodMonthly')
          : rule.kind === 'daily'
            ? t('nest.home.periodDaily')
            : t('nest.home.periodEach');
    const once =
      common &&
      !rule?.kind.startsWith('weekly') &&
      !rule?.kind.startsWith('monthly') &&
      !rule?.measure &&
      common.target === 1 &&
      isDefaultCountUnit(common.unit);
    const selected = highlight?.nestId === activeNest.id && highlight.rowId === row.id;
    const retry = nestClient.pendingJoinFor?.(activeNest.id, row.id);
    const joining = joiningRowId === row.id;
    const title = (
      <>
        {meta.allPrivate ? (
          <Icon name="lock" size={24} color={colors.primary} />
        ) : (
          <SpotIllustration
            iconId={meta.iconId ?? kindIconMeta(meta.kind).iconId}
            name={meta.title}
            size={width < 360 ? 28 : 36}
          />
        )}
        <View style={{ flex: 1 }}>
          <AppText variant="callout" style={styles.boldText} numberOfLines={2}>
            {meta.title}
          </AppText>
          {common ? (
            <AppText variant="caption" tone="secondary">
              {period} {common.target.toLocaleString('en-US')} {common.unit || t('units.times')}
            </AppText>
          ) : null}
        </View>
      </>
    );
    return (
      <View
        key={row.id}
        ref={selected ? selectedRow : null}
        collapsable={false}
        style={[
          styles.entry,
          { borderBottomColor: colors.hairline },
          comparing && styles.pair,
          selected && { backgroundColor: colors.accentSoft },
        ]}
      >
        <View style={comparing ? styles.projectColumn : styles.titleLine}>
          {meta.joined ? (
            <Pressable
              style={styles.title}
              accessibilityRole="button"
              accessibilityLabel={t('nest.home.manageRowA11y', { title: meta.title })}
              onPress={() => openNestProjects({ mode: 'manage', nestId: activeNest.id, rowId: row.id })}
            >
              {title}
            </Pressable>
          ) : (
            <View style={styles.title}>{title}</View>
          )}
          {meta.canJoin ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('nest.home.joinRowA11y', { title: meta.title })}
              disabled={joining || (state.offline && !retry)}
              onPress={() => void handleDirectJoinRow(activeNest.id, row.id)}
              style={[styles.join, { opacity: state.offline && !retry ? 0.45 : 1 }]}
            >
              {joining ? (
                <ActivityIndicator color={colors.primary} />
              ) : (
                <AppText variant="callout" color={colors.primary}>
                  {retry ? t('nest.home.retryJoin') : t('nest.home.plusJoin')}
                </AppText>
              )}
            </Pressable>
          ) : null}
        </View>
        {participants.map((p) => {
          const me = p.memberId === activeNest.me;
          const alias = me ? t('common.me') : memberAliasOf(activeNest, p.memberId);
          const status = formatTrackStatus(p, row);
          const key = row.id + ':' + p.memberId;
          const doneTodayLabel = t('nest.progress.doneToday');
          const notStartedLabel = t('nest.progress.notStarted');
          const value =
            common && !once && p.progress?.detail
              ? `${p.progress.detail.value.toLocaleString('en-US')} ${common.unit}`
              : status.text === doneTodayLabel
                ? t('nest.progress.doneShort')
                : status.text;
          const showBar =
            !status.paused &&
            !once &&
            (p.visibility === 'detail' && p.progress?.detail
              ? status.text !== doneTodayLabel && status.text !== notStartedLabel
              : status.pct > 0 && status.pct < 100);
          return (
            <Pressable
              key={p.memberId}
              accessibilityRole="button"
              disabled={status.paused && !me}
              accessibilityLabel={
                me
                  ? t('nest.home.viewMyProjectA11y', { title: meta.title })
                  : t('nest.home.interactWithA11y', { alias })
              }
              accessibilityHint={me ? t('nest.home.viewMyProjectHint') : meta.title}
              accessibilityValue={{ text: status.text }}
              style={({ pressed }) => [comparing ? styles.column : styles.line, pressed && styles.pressed]}
              onPress={() => {
                if (me) {
                  openProjectTarget(activeNest.id, row.id);
                  return;
                }
                openNestInteractSheet({
                  nest: activeNest,
                  row,
                  participant: p,
                  offline: state.offline,
                  onBurst: (reaction) => celebrate(reaction, key),
                });
              }}
            >
              {!comparing ? (
                <AppText variant="caption" tone="secondary" style={styles.name}>
                  {alias}
                </AppText>
              ) : null}
              <View style={comparing ? styles.value : styles.wideValue}>
                <AppText
                  variant="numberS"
                  style={styles.tabularNums}
                  color={
                    status.pct >= 100
                      ? colors.primary
                      : status.paused || status.pct === 0
                        ? colors.textSecondary
                        : colors.text
                  }
                >
                  {value}
                </AppText>
                {showBar ? (
                  <View style={[styles.rail, { backgroundColor: colors.sunken }]}>
                    <View style={[styles.rail, { backgroundColor: colors.primary, width: `${status.pct}%` }]} />
                  </View>
                ) : null}
              </View>
              {!me ? (
                <PetalBurst trigger={burstEvent?.key === key ? burstEvent.seq : 0} tone={burstEvent?.tone} />
              ) : null}
            </Pressable>
          );
        })}
      </View>
    );
  };

  return (
    <View style={styles.root}>
      {/* 吸顶收缩顶栏：顶部随宠物窗景取色，上滑收缩窝名并收敛回纸面底色 */}
      <Animated.View style={[styles.stickyHeader, { paddingTop: topInset }, stickyHeaderBgStyle]}>
        <Animated.View style={[styles.stickyHeaderRow, { paddingHorizontal: sidePad }, stickyHeaderRowStyle]}>
          {backButton}
          <Animated.View
            style={[styles.nestTitleWrap, stickyTitleStyle]}
            onLayout={(e) => {
              titleWidth.value = e.nativeEvent.layout.width;
            }}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('nest.home.switchNestA11y', { name: activeNest.name })}
              onPress={() =>
                openNestSwitcherSheet({
                  nests: state.nests,
                  activeNestId: activeNest.id,
                  onOpenCreate: openCreateRoute,
                  onOpenJoin: openJoinRoute,
                  onSelect: (id) => {
                    setMemberFilter('all');
                    setSelectedNestId(id);
                  },
                })
              }
              style={styles.nestSwitchBtn}
            >
              <AppText
                style={{ flexShrink: 1 }}
                variant={showInlineHeader ? 'title1' : 'title2'}
                color={scheme === 'dark' ? colors.text : colors.primary}
                numberOfLines={1}
              >
                {activeNest.name}
              </AppText>
              <JournalIcon name="down" size={18} color={coverTone.subInk} />
            </Pressable>
          </Animated.View>

          {showInlineHeader ? (
            <GlassGroup spacing={8} style={styles.headerTools}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('nest.home.messagesA11y')}
                onPress={handleOpenInbox}
                hitSlop={4}
                style={({ pressed }) => [styles.toolBtn, pressed && styles.pressed]}
              >
                <GlassSurface variant="lightCircle" borderRadius={20} isInteractive style={styles.toolGlass}>
                  <JournalIcon name="mail" size={19} color={colors.text} />
                </GlassSurface>
                {hasUnreadMessages ? (
                  <View
                    accessibilityLabel={t('nest.home.unreadMessagesA11y')}
                    style={[styles.unreadDot, { backgroundColor: colors.petal, borderColor: colors.background }]}
                  />
                ) : null}
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('nest.home.moreA11y')}
                onPress={handleOpenMenu}
                hitSlop={4}
                style={({ pressed }) => [styles.toolBtn, pressed && styles.pressed]}
              >
                <GlassSurface variant="lightCircle" borderRadius={20} isInteractive style={styles.toolGlass}>
                  <JournalIcon name="more" size={19} color={colors.text} />
                </GlassSurface>
              </Pressable>
            </GlassGroup>
          ) : null}
        </Animated.View>
        <Animated.View
          pointerEvents="none"
          style={[styles.stickyHairline, { backgroundColor: colors.hairline }, stickyHairlineStyle]}
        />
      </Animated.View>

      <Animated.ScrollView
        ref={scrollRef}
        style={styles.root}
        scrollEnabled={!stageLocked}
        onScroll={handleScroll}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingBottom: bottomPad }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void handleManualRefresh()}
            tintColor={colors.accent}
            progressViewOffset={topBleed}
          />
        }
      >
        {/* 通栏 5 层可互动宠物窗台（支持分部位轻点、揉搓、拎起拖拽、玩玩具与半屏展开） */}
        <View style={styles.sceneStage}>
          {renderPetVisual ? (
            <View style={{ paddingTop: topBleed, backgroundColor: coverTone.topTint }}>
              <PetSceneStage
                pet={activeNest.pet}
                petName={activeNest.petName}
                subtitle={t('common.dayOrdinal', { count: days })}
                stage={stage.name}
                footprints={activeNest.footprints}
                action={petAction}
                compact
                welcomeKey={welcomeKey}
                flowerKey={flowerKey}
                renderPetVisual={renderPetVisual}
                onPetPress={() => handlePetPress(activeNest.petName, activeNest.pet)}
              />
            </View>
          ) : (
            <InteractivePetStage
              key={activeNest.id}
              pet={activeNest.pet}
              petName={activeNest.petName}
              situation={petSituation}
              appearance={activeNest.appearance}
              compactHeight={sceneHeight}
              topBleed={topBleed}
              hasUnreadMessages={hasUnreadMessages}
              clapTrigger={clapKey}
              petalTrigger={flowerKey}
              welcomeTrigger={welcomeKey}
              onPressMail={handleOpenInbox}
              onInteractionLockChange={setStageLocked}
            />
          )}
        </View>

        {/* 窗下素纸相伴条：左宠物相伴/邀请，右共同回忆 */}
        <View style={[styles.metaStrip, { paddingHorizontal: sidePad, borderBottomColor: colors.hairline }]}>
          {activeNest.members.length <= 1 && isOwner ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('nest.home.inviteFriends')}
              hitSlop={6}
              onPress={() => openNestInviteSheet(activeNest, state.offline)}
              style={({ pressed }) => [styles.metaLeftBtn, pressed && styles.pressed]}
            >
              <AppText variant="caption" color={colors.text} style={styles.boldText} numberOfLines={1}>
                {activeNest.petName}
              </AppText>
              <AppText variant="caption" tone="secondary">
                ·
              </AppText>
              <JournalIcon name="plus" size={13} color={colors.primary} />
              <AppText variant="caption" color={colors.primary} style={styles.boldText} numberOfLines={1}>
                {t('nest.home.inviteFriends')}
              </AppText>
            </Pressable>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('nest.home.viewMembersA11y', { count: activeNest.members.length })}
              hitSlop={6}
              onPress={() =>
                openNestMembersSheet({
                  nest: activeNest,
                  offline: state.offline,
                  onFilterMember: (id) => setMemberFilter(id),
                })
              }
              style={({ pressed }) => [styles.metaLeftBtn, pressed && styles.pressed]}
            >
              <CountUpText
                key={activeNest.id}
                value={days}
                format={(n) => t('nest.home.companionBanner', { petName: activeNest.petName, days: n })}
                playKey={`nest-days:${activeNest.id}`}
                delayMs={280}
                durationMs={days > 60 ? 1100 : 800}
                variant="caption"
                color={colors.text}
                style={[styles.boldText, styles.tabularNums]}
                numberOfLines={1}
              />
            </Pressable>
          )}

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('nest.home.memoriesA11y', { count: activeNest.footprints })}
            hitSlop={6}
            onPress={() => openNestMemories(activeNest)}
            style={({ pressed }) => [styles.metaRightBtn, pressed && styles.pressed]}
          >
            <JournalIcon name="paw" size={14} color={colors.primary} />
            <AppText variant="caption" color={colors.primary} style={styles.boldText}>
              {t('nest.home.memories')}
            </AppText>
            <JournalIcon name="right" size={14} color={colors.primary} />
          </Pressable>
        </View>

        {state.offline || state.error ? <View style={styles.bannersTop}>{renderStatusBanners()}</View> : null}

        {/* 一起坚持标题行：只统计共同参与的项目，按项目计一次 */}
        <View style={[styles.sectionHead, { paddingHorizontal: sidePad }]}>
          <View style={styles.sectionTitleGroup}>
            <AppText variant="title2">{t('nest.home.togetherHeading')}</AppText>
            {together.length > 0 ? (
              <AppText variant="caption" tone="secondary" style={styles.summaryCount}>
                {t('common.itemsCount', { count: together.length })}
              </AppText>
            ) : null}
          </View>
          {activeNest.rows.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('nest.home.shareProject')}
              hitSlop={8}
              onPress={() => openNestProjects({ mode: 'add', nestId: activeNest.id })}
              style={({ pressed }) => [styles.shareTextBtn, pressed && styles.pressed]}
            >
              <JournalIcon name="plus" size={14} color={colors.primary} />
              <AppText variant="callout" color={colors.primary} style={styles.boldText}>
                {t('nest.home.shareProject')}
              </AppText>
            </Pressable>
          ) : null}
        </View>

        {/* 成员筛选条：仅 3 人及以上显示 */}
        {showFilter && !partner ? (
          <FadingHorizontalScroll contentContainerStyle={[styles.chipRow, { paddingHorizontal: sidePad }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: memberFilter === 'all' }}
              onPress={() => {
                if (memberFilter === 'all') return;
                feedback.select();
                setMemberFilter('all');
              }}
              style={[
                styles.filterChip,
                {
                  backgroundColor: memberFilter === 'all' ? colors.primary : colors.card,
                  borderColor: memberFilter === 'all' ? colors.primary : colors.hairline,
                },
              ]}
            >
              <AppText variant="callout" color={memberFilter === 'all' ? colors.onPrimary : colors.text}>
                {t('common.all')}
              </AppText>
            </Pressable>

            {activeNest.members.map((member, memberIdx) => {
              const selected = memberFilter === member.id;
              const label = member.id === activeNest.me ? t('common.me') : memberAliasOf(activeNest, member.id);
              return (
                <Pressable
                  key={member.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={t('nest.home.filterMemberA11y', { label })}
                  onPress={() => {
                    if (selected) return;
                    feedback.select();
                    setMemberFilter(member.id);
                  }}
                  style={[
                    styles.filterChip,
                    {
                      backgroundColor: selected ? colors.primary : colors.card,
                      borderColor: selected ? colors.primary : colors.hairline,
                    },
                  ]}
                >
                  <MemberAvatar memberId={member.id} alias={label} size={20} toneIndex={memberIdx} />
                  <AppText
                    variant="callout"
                    color={selected ? colors.onPrimary : colors.text}
                    numberOfLines={1}
                    style={styles.filterChipText}
                  >
                    {label}
                  </AppText>
                </Pressable>
              );
            })}
          </FadingHorizontalScroll>
        ) : null}

        {hasPausedOwnShare ? (
          <View style={{ paddingHorizontal: sidePad, marginBottom: space.sm }}>
            <AppText variant="caption" tone="secondary" align="center">
              {t('nest.home.autoResumingSync')}
            </AppText>
          </View>
        ) : null}

        {partner ? (
          <View style={{ paddingHorizontal: sidePad }}>
            <JournalMembers
              key={activeNest.id + partner.id}
              nest={activeNest}
              partnerId={partner.id}
              offline={state.offline}
              onSwitch={switchMember}
              onSent={celebrate}
            />
            {showFilter ? (
              <Pressable style={styles.join} accessibilityRole="button" onPress={() => setMemberFilter('all')}>
                <AppText variant="caption" color={colors.primary}>
                  {t('nest.home.viewAllMembers')}
                </AppText>
              </Pressable>
            ) : null}
          </View>
        ) : null}
        {filteredRows.length === 0 ? (
          <View style={[styles.emptyRowsBox, { paddingHorizontal: sidePad }]}>
            <AppText variant="callout" tone="secondary" align="center">
              {activeNest.rows.length === 0 ? t('nest.home.emptyRows') : t('nest.home.emptyMemberRows')}
            </AppText>
            {activeNest.rows.length === 0 ? (
              <CandyButton
                label={t('nest.home.shareFirstProject')}
                size="md"
                onPress={() => openNestProjects({ mode: 'add', nestId: activeNest.id })}
              />
            ) : (
              <CandyButton
                label={t('nest.home.viewAll')}
                variant="secondary"
                size="md"
                onPress={() => setMemberFilter('all')}
              />
            )}
          </View>
        ) : (
          <View style={{ paddingHorizontal: sidePad }}>
            {together.map(renderRow)}
            {solo.length ? (
              <>
                <AppText variant="callout" tone="secondary" style={{ marginTop: 16 }}>
                  {t('nest.home.mySoloShared')}
                </AppText>
                {solo.map(renderRow)}
              </>
            ) : null}
            {shared.length ? (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('nest.home.partnerShared')}
                  accessibilityState={{ expanded }}
                  onPress={() => setShareToggle({ nestId: activeNest.id, open: !expanded })}
                  style={styles.disclosure}
                >
                  <AppText variant="title3">{t('nest.home.partnerShared')}</AppText>
                  <AppText variant="caption" tone="secondary">
                    {t('common.itemsCount', { count: shared.length })}
                  </AppText>
                  <View style={{ flex: 1 }} />
                  {!expanded
                    ? shared.slice(0, 2).map((row) => {
                        const meta = rowDisplayMeta(row, activeNest.me);
                        return meta.allPrivate ? (
                          <Icon key={row.id} name="lock" size={18} color={colors.textSecondary} />
                        ) : (
                          <SpotIllustration
                            key={row.id}
                            iconId={meta.iconId ?? kindIconMeta(meta.kind).iconId}
                            size={26}
                            name={meta.title}
                          />
                        );
                      })
                    : null}
                  <View style={{ transform: [{ rotate: expanded ? '180deg' : '0deg' }] }}>
                    <JournalIcon name="down" size={16} color={colors.textSecondary} />
                  </View>
                </Pressable>
                {expanded ? shared.map(renderRow) : null}
              </>
            ) : null}
          </View>
        )}
      </Animated.ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  tabularNums: { fontVariant: ['tabular-nums'] },
  root: { flex: 1 },
  stickyHeader: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: screenLayer.header,
  },
  stickyHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  stickyHairline: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: StyleSheet.hairlineWidth,
  },
  nestTitleWrap: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  bannersTop: {
    marginTop: space.sm,
  },
  topHeader: {
    minHeight: 62,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  nestTitle: { flex: 1 },
  nestSwitchBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
    minHeight: 44,
  },
  headerTools: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginRight: -4,
  },
  toolBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  toolGlass: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadDot: {
    position: 'absolute',
    top: 5,
    right: 5,
    width: 9,
    height: 9,
    borderRadius: 4.5,
    borderWidth: 1.5,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: space.sm,
  },
  bannerText: { flex: 1 },
  emptyHeroBody: {
    paddingVertical: space.xl,
    gap: space.sm,
    alignItems: 'center',
  },
  emptyActions: {
    width: '100%',
    gap: space.sm,
    marginTop: space.md,
  },
  sceneStage: {
    position: 'relative',
  },
  metaStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    minHeight: 42,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  metaLeftBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    flexShrink: 1,
  },
  metaRightBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 40,
    flexShrink: 0,
  },
  boldText: { fontWeight: '600' },
  sectionHead: {
    marginTop: 10,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sectionTitleGroup: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
    flexShrink: 1,
  },
  summaryCount: {
    fontVariant: ['tabular-nums'],
  },
  shareTextBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 44,
    paddingLeft: 8,
  },
  chipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingBottom: space.sm,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    paddingHorizontal: space.md,
    minHeight: 36,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
  },
  filterChipText: { maxWidth: 88 },
  emptyRowsBox: {
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.xl,
  },
  entry: { paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, minHeight: 72 },
  pair: { flexDirection: 'row', alignItems: 'center' },
  titleLine: { flexDirection: 'row', alignItems: 'center' },
  title: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 44 },
  projectColumn: { width: '40%', paddingRight: 5, flexDirection: 'row' },
  column: { flex: 1, minWidth: 0, minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, paddingLeft: 16 },
  name: { width: '28%' },
  wideValue: { flex: 1, gap: 5 },
  value: { gap: 6 },
  rail: { height: 3, borderRadius: 2 },
  join: { alignSelf: 'flex-end', minHeight: 44, justifyContent: 'center', paddingHorizontal: 5 },
  disclosure: { flexDirection: 'row', alignItems: 'center', minHeight: 64, gap: 7 },
  pressed: {
    opacity: 0.65,
  },
});
