/**
 * 搭子小窝主界面（窗边日记新版 — docs/window-journal/daily.jpg 右图 & interaction.md 5）：
 * - 未登录/无小窝：通栏窗座插图 + 一起坚持吧 + 邀请朋友 / 我有邀请码 / 已有小窝登录；
 * - 有小窝：窝名（多窝可切）、通栏窗座小猫、同伴天数与共同回忆栏、一起坚持分组列表；
 * - 项目行：手绘物件 + 标题 + 未加入时右侧「＋ 加入」与下方短提示「加入后同步你的进度」；
 * - 朋友行：已完成一键「❀ 送花」（轻触 + 送花纸张声），进行中一键「加油」（轻触无声），点人打开互动面板。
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

import type { Nest, NestRow, Participant } from '@/domain/dazi/nest';
import { openAccountAuthSheet } from '@/features/dazi/account/AccountAuthSheet';
import { openNestProjects } from '@/features/dazi/project/NestProjects';
import { clock } from '@/platform/clock';
import { feedback } from '@/platform/feedback';
import { nestClient } from '@/services/dazi/nestClient';
import { overlay } from '@/stores/overlayQueue';
import { useTabNavigation } from '@/stores/tabNavigation';
import { AppText } from '@/ui/components/AppText';
import { CountUpText } from '@/ui/components/CountUpText';
import { CandyButton } from '@/ui/components/CandyButton';
import { FadingHorizontalScroll } from '@/ui/components/FadingHorizontalScroll';
import { PetalBurst, type PetalBurstTone } from '@/ui/components/PetalBurst';
import { Icon } from '@/ui/icons/Icon';
import { useMotionReduced } from '@/ui/motion';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { FLOATING_TAB_BAR_CLEARANCE, inset, radius, screenLayer, space } from '@/ui/tokens';
import { sceneCoverThemeOf, type WindowSceneKind } from '@/ui/windowJournal/assets';
import { GlassGroup, GlassSurface } from '@/ui/windowJournal/GlassSurface';
import { JournalIcon } from '@/ui/windowJournal/NavIcons';
import { SpotIllustration } from '@/ui/windowJournal/SpotIllustration';

import { InteractivePetStage } from './InteractivePetStage';
import { summarizeNestPetContext } from './petStageConfig';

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
  if (paused) return { text: '暂未更新', pct: 0, paused: true };
  if (participant.visibility === 'detail' && participant.progress?.detail) {
    return { text: formatParticipantProgress(participant, row), pct, paused: false };
  }
  if (pct >= 100) return { text: '已达标', pct: 100, paused: false };
  if (pct === 0) return { text: '未打卡', pct: 0, paused: false };
  return { text: `${pct}%`, pct, paused: false };
}

export function summarizeNestToday(rows: readonly NestRow[]): { done: number; total: number } {
  let done = 0;
  let total = 0;
  for (const row of rows) {
    for (const p of row.participants) {
      if (p.syncState === 'paused') continue;
      total += 1;
      if ((p.progress?.percent ?? 0) >= 100) done += 1;
    }
  }
  return { done, total };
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
  const reduced = useMotionReduced();
  const { width, height: screenHeight } = useWindowDimensions();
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
  const [isFocused, setIsFocused] = useState(true);
  const [isForeground, setIsForeground] = useState(AppState.currentState === 'active');
  const [joiningRowId, setJoiningRowId] = useState<string | null>(null);
  const [quickReactKey, setQuickReactKey] = useState<string | null>(null);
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
  const focusedRef = useRef(isFocused);
  focusedRef.current = isFocused;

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
    const current = nestClient.getState();
    if (!current.connected) {
      if (!current.configured) {
        overlay.toast(nestCopy.unconfiguredBody);
        return;
      }
      if (current.accountMode) {
        openAccountAuthSheet({
          title: '登录后创建小窝',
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
  }, [pendingShareProjectId, router]);

  const openJoinRoute = useCallback(() => {
    const current = nestClient.getState();
    if (!current.connected) {
      if (!current.configured) {
        overlay.toast(nestCopy.unconfiguredBody);
        return;
      }
      if (current.accountMode) {
        openAccountAuthSheet({
          title: '登录后加入小窝',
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
  }, [router]);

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

  const handleDirectJoinRow = useCallback(
    async (nestId: string, rowId: string) => {
      const hasPending = Boolean(nestClient.pendingJoinFor?.(nestId, rowId));
      if (joiningRowId || (state.offline && !hasPending)) {
        if (state.offline && !hasPending) overlay.toast('当前离线，联网后再加入项目');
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
        overlay.toast('已加入，可在今日打卡');
      } catch (err) {
        feedback.error(`nest-join:${rowId}`);
        overlay.toast(err instanceof Error ? err.message : '加入失败，请稍后重试');
      } finally {
        setJoiningRowId(null);
      }
    },
    [joiningRowId, state.offline],
  );

  const handleQuickReact = useCallback(
    async (nest: Nest, row: NestRow, participant: Participant, done: boolean) => {
      const key = `${row.id}:${participant.memberId}`;
      if (quickReactKey || state.offline) return;
      const alias = memberAliasOf(nest, participant.memberId);
      const reqId = `quick:${nest.id}:${key}:${clock.now()}`;
      setQuickReactKey(key);
      try {
        if (done) {
          await nestClient.send(
            {
              type: 'react',
              nestId: nest.id,
              rowId: row.id,
              memberId: participant.memberId,
              reaction: 'flower',
            },
            reqId,
          );
          feedback.sendFlower(reqId);
          setFlowerKey((k) => k + 1);
          triggerRowBurst(key, 'petal');
          overlay.toast(`已给${alias}送了一朵花`);
        } else {
          await nestClient.send(
            {
              type: 'react',
              nestId: nest.id,
              rowId: row.id,
              memberId: participant.memberId,
              reaction: 'encourage',
              text: '一起加油呀！',
            },
            reqId,
          );
          feedback.mutateSuccess();
          triggerRowBurst(key, 'moss');
          overlay.toast(`已给${alias}加油`);
        }
      } catch (err) {
        feedback.error(`nest-react:${key}`);
        overlay.toast(err instanceof Error ? err.message : '发送失败，请稍后重试');
      } finally {
        setQuickReactKey(null);
      }
    },
    [quickReactKey, state.offline, triggerRowBurst],
  );

  const handlePetPress = useCallback((petName: string, species: 'cat' | 'dog') => {
    feedback.petAnimal();
    overlay.toast(`${petName}${petSpeciesMeta[species].pettedLine}`, { durationMs: 2200 });
  }, []);

  const bottomPad = inTabBar
    ? Math.max(insets.bottom, 8) + FLOATING_TAB_BAR_CLEARANCE + 16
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
              搭子
            </AppText>
          </View>
        ) : null}

        {state.connected ? renderStatusBanners() : null}

        {renderPetVisual ? (
          <PetSceneStage
            pet="cat"
            petName={petSpeciesMeta.cat.defaultName}
            subtitle=""
            stage="到家"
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
          <View style={styles.emptyActions}>
            <CandyButton label="邀请朋友" disabled={state.connected && state.offline} onPress={openCreateRoute} />
            <CandyButton
              label="我有邀请码"
              variant="secondary"
              disabled={state.connected && state.offline}
              onPress={openJoinRoute}
            />
            {!state.connected && state.configured && state.accountMode ? (
              <CandyButton
                label="已有小窝？登录"
                variant="text"
                size="sm"
                onPress={() => openAccountAuthSheet({ title: '邮箱登录' })}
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
  const todaySummary = summarizeNestToday(filteredRows);
  const currentHour = new Date(clock.now()).getHours();
  const petSituation = summarizeNestPetContext(activeNest, {
    hour: currentHour,
    todayStr,
    hasUnreadMessages,
  });
  const partnerDotSwatches =
    scheme === 'dark'
      ? [colors.petal, '#E7B96B', '#8BC29A', '#E59A7D']
      : [colors.petal, '#C9892E', '#5B8266', '#B86A4B'];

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
            {state.nests.length > 1 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`切换小窝，当前 ${activeNest.name}`}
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
                  color={coverTone.ink}
                  numberOfLines={1}
                >
                  {activeNest.name}
                </AppText>
                <JournalIcon name="down" size={18} color={coverTone.subInk} />
              </Pressable>
            ) : (
              <AppText variant={showInlineHeader ? 'title1' : 'title2'} color={coverTone.ink} numberOfLines={1}>
                {activeNest.name}
              </AppText>
            )}
          </Animated.View>

          {showInlineHeader ? (
            <GlassGroup spacing={8} style={styles.headerTools}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="消息"
                onPress={handleOpenInbox}
                hitSlop={4}
                style={({ pressed }) => [styles.toolBtn, pressed && styles.pressed]}
              >
                <GlassSurface variant="lightCircle" borderRadius={20} isInteractive style={styles.toolGlass}>
                  <JournalIcon name="mail" size={19} color={colors.text} />
                </GlassSurface>
                {hasUnreadMessages ? (
                  <View
                    accessibilityLabel="有新的搭子消息"
                    style={[styles.unreadDot, { backgroundColor: colors.petal, borderColor: colors.background }]}
                  />
                ) : null}
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="更多"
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
                subtitle={`第 ${days} 天`}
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
              accessibilityLabel="邀请朋友"
              hitSlop={6}
              onPress={() => openNestInviteSheet(activeNest, state.offline)}
              style={({ pressed }) => [styles.metaLeftBtn, pressed && styles.pressed]}
            >
              <View style={[styles.metaDot, { backgroundColor: colors.petal }]} />
              <AppText variant="caption" color={colors.text} style={styles.boldText} numberOfLines={1}>
                {activeNest.petName}
              </AppText>
              <AppText variant="caption" tone="secondary">
                ·
              </AppText>
              <JournalIcon name="plus" size={13} color={colors.primary} />
              <AppText variant="caption" color={colors.primary} style={styles.boldText} numberOfLines={1}>
                邀请朋友
              </AppText>
            </Pressable>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`查看小窝成员，共 ${activeNest.members.length} 人`}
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
              <View style={[styles.metaDot, { backgroundColor: colors.petal }]} />
              <CountUpText
                key={activeNest.id}
                value={days}
                format={(n) => `${activeNest.petName} · 相伴 ${n} 天`}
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
            accessibilityLabel={`共同脚印 ${activeNest.footprints} 枚，查看共同回忆`}
            hitSlop={6}
            onPress={() => openNestMemories(activeNest)}
            style={({ pressed }) => [styles.metaRightBtn, pressed && styles.pressed]}
          >
            <JournalIcon name="paw" size={14} color={colors.primary} />
            <AppText variant="caption" color={colors.primary} style={styles.boldText}>
              共同回忆
            </AppText>
            <JournalIcon name="right" size={14} color={colors.primary} />
          </Pressable>
        </View>

        {state.offline || state.error ? <View style={styles.bannersTop}>{renderStatusBanners()}</View> : null}

        {/* 一起坚持标题行：左标题 + 今日摘要，右轻文字「＋ 分享」 */}
        <View style={[styles.sectionHead, { paddingHorizontal: sidePad }]}>
          <View style={styles.sectionTitleGroup}>
            <AppText variant="title2">一起坚持</AppText>
            {todaySummary.total > 0 ? (
              <AppText variant="caption" tone="secondary" style={styles.summaryCount}>
                {`今日 ${todaySummary.done} / ${todaySummary.total}`}
              </AppText>
            ) : null}
          </View>
          {activeNest.rows.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="分享项目"
              hitSlop={8}
              onPress={() => openNestProjects({ mode: 'add', nestId: activeNest.id })}
              style={({ pressed }) => [styles.shareTextBtn, pressed && styles.pressed]}
            >
              <JournalIcon name="plus" size={14} color={colors.primary} />
              <AppText variant="callout" color={colors.primary} style={styles.boldText}>
                分享
              </AppText>
            </Pressable>
          ) : null}
        </View>

        {/* 成员筛选条：仅 3 人及以上显示 */}
        {showFilter ? (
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
                全部
              </AppText>
            </Pressable>

            {activeNest.members.map((member, memberIdx) => {
              const selected = memberFilter === member.id;
              const label = member.id === activeNest.me ? '我' : memberAliasOf(activeNest, member.id);
              return (
                <Pressable
                  key={member.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`筛选 ${label}`}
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
              正在自动恢复项目同步…
            </AppText>
          </View>
        ) : null}

        {/* 方案 A：紧凑双轨对比项目列表 */}
        {filteredRows.length === 0 ? (
          <View style={[styles.emptyRowsBox, { paddingHorizontal: sidePad }]}>
            <AppText variant="callout" tone="secondary" align="center">
              {activeNest.rows.length === 0 ? '还没有分享项目' : '这位朋友还没有分享项目'}
            </AppText>
            {activeNest.rows.length === 0 ? (
              <CandyButton
                label="分享第一个项目"
                size="md"
                onPress={() => openNestProjects({ mode: 'add', nestId: activeNest.id })}
              />
            ) : (
              <CandyButton label="查看全部" variant="secondary" size="md" onPress={() => setMemberFilter('all')} />
            )}
          </View>
        ) : (
          <View style={{ paddingHorizontal: sidePad }}>
            {filteredRows.map((row, rowIndex) => {
              const meta = rowDisplayMeta(row, activeNest.me);
              const iconMeta = kindIconMeta(meta.kind);
              const participants = sortedParticipants(row, activeNest.me);
              const otherParticipants = participants.filter((p) => p.memberId !== activeNest.me);
              const singlePartner = otherParticipants.length === 1 ? otherParticipants[0]! : null;
              const singlePartnerAlias = singlePartner ? memberAliasOf(activeNest, singlePartner.memberId) : '';
              const singlePartnerStatus = singlePartner ? formatTrackStatus(singlePartner, row) : null;
              const singlePartnerReactKey = singlePartner ? `${row.id}:${singlePartner.memberId}` : '';
              const singlePartnerSending = Boolean(singlePartner && quickReactKey === singlePartnerReactKey);
              const isJoining = joiningRowId === row.id;
              const hasPendingRetry = Boolean(nestClient.pendingJoinFor?.(activeNest.id, row.id));
              const isLastRow = rowIndex === filteredRows.length - 1;
              const multiTrack = participants.length >= 2;
              const multiPartner = otherParticipants.length >= 2;

              const openPartnerInteract = (participant: Participant) => {
                openNestInteractSheet({
                  nest: activeNest,
                  row,
                  participant,
                  offline: state.offline,
                  onBurst: (reaction) => {
                    const rowKey = `${row.id}:${participant.memberId}`;
                    if (reaction === 'highFive') {
                      setClapKey((k) => k + 1);
                      triggerRowBurst(rowKey, 'petal', 140);
                    } else if (reaction === 'flower') {
                      setFlowerKey((k) => k + 1);
                      triggerRowBurst(rowKey, 'petal', 140);
                    } else if (reaction === 'encourage') {
                      triggerRowBurst(rowKey, 'moss', 140);
                    }
                  },
                });
              };

              const titleContent = (
                <View style={styles.groupTitleRow}>
                  {meta.allPrivate ? (
                    <View style={[styles.privateIcon, { backgroundColor: colors.accentSoft }]}>
                      <Icon name="lock" size={16} color={colors.primary} />
                    </View>
                  ) : (
                    <SpotIllustration iconId={meta.iconId ?? iconMeta.iconId} name={meta.title} size={34} />
                  )}
                  <AppText variant="title3" numberOfLines={1} style={styles.groupTitle}>
                    {meta.title}
                  </AppText>
                </View>
              );

              return (
                <View
                  key={row.id}
                  ref={highlight?.nestId === activeNest.id && highlight.rowId === row.id ? selectedRow : null}
                  collapsable={false}
                  style={[
                    styles.projectGroup,
                    !isLastRow && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline },
                    highlight?.nestId === activeNest.id &&
                      highlight.rowId === row.id && { backgroundColor: colors.accentSoft, borderRadius: 12 },
                  ]}
                >
                  {/* 行 1：项目标题（已加入点击直接管理）+ 右侧单一胶囊动作 */}
                  <View style={styles.groupHead}>
                    {meta.joined ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`管理${meta.title}`}
                        hitSlop={4}
                        onPress={() => openNestProjects({ mode: 'manage', nestId: activeNest.id, rowId: row.id })}
                        style={({ pressed }) => [styles.groupTitlePress, pressed && styles.pressed]}
                      >
                        {titleContent}
                      </Pressable>
                    ) : (
                      <View style={styles.groupTitlePress}>{titleContent}</View>
                    )}

                    {!meta.joined && meta.canJoin ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`加入 ${meta.title}`}
                        disabled={isJoining || (state.offline && !hasPendingRetry)}
                        onPress={() => void handleDirectJoinRow(activeNest.id, row.id)}
                        style={({ pressed }) => [
                          styles.actionPill,
                          {
                            backgroundColor: colors.accentSoft,
                            opacity: isJoining || (state.offline && !hasPendingRetry) ? 0.5 : pressed ? 0.72 : 1,
                          },
                        ]}
                      >
                        {isJoining ? (
                          <ActivityIndicator size="small" color={colors.primary} />
                        ) : (
                          <AppText variant="caption" color={colors.primary} style={styles.boldText}>
                            {hasPendingRetry ? '重试加入' : '＋ 加入'}
                          </AppText>
                        )}
                      </Pressable>
                    ) : singlePartner && singlePartnerStatus && !singlePartnerStatus.paused ? (
                      singlePartnerStatus.pct >= 100 ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`给${singlePartnerAlias}送花`}
                          hitSlop={6}
                          disabled={singlePartnerSending || state.offline}
                          onPress={() => void handleQuickReact(activeNest, row, singlePartner, true)}
                          style={({ pressed }) => [
                            styles.actionPill,
                            { backgroundColor: colors.tabPill },
                            (singlePartnerSending || state.offline) && styles.disabledPill,
                            pressed && styles.pressed,
                          ]}
                        >
                          {singlePartnerSending ? (
                            <ActivityIndicator size="small" color={colors.emphasis} />
                          ) : (
                            <>
                              <SpotIllustration spot="poppy" size={15} />
                              <AppText variant="caption" color={colors.emphasis} style={styles.boldText}>
                                送花
                              </AppText>
                            </>
                          )}
                          <PetalBurst
                            trigger={burstEvent?.key === singlePartnerReactKey ? burstEvent.seq : 0}
                            tone="petal"
                          />
                        </Pressable>
                      ) : singlePartnerStatus.pct > 0 ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`给${singlePartnerAlias}加油`}
                          hitSlop={6}
                          disabled={singlePartnerSending || state.offline}
                          onPress={() => void handleQuickReact(activeNest, row, singlePartner, false)}
                          style={({ pressed }) => [
                            styles.actionPill,
                            { backgroundColor: colors.accentSoft },
                            (singlePartnerSending || state.offline) && styles.disabledPill,
                            pressed && styles.pressed,
                          ]}
                        >
                          {singlePartnerSending ? (
                            <ActivityIndicator size="small" color={colors.primary} />
                          ) : (
                            <AppText variant="caption" color={colors.primary} style={styles.boldText}>
                              加油
                            </AppText>
                          )}
                          <PetalBurst
                            trigger={burstEvent?.key === singlePartnerReactKey ? burstEvent.seq : 0}
                            tone={burstEvent?.key === singlePartnerReactKey ? burstEvent.tone : 'moss'}
                          />
                        </Pressable>
                      ) : (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`给${singlePartnerAlias}打气`}
                          hitSlop={6}
                          onPress={() => openPartnerInteract(singlePartner)}
                          style={({ pressed }) => [
                            styles.actionPill,
                            styles.nudgePill,
                            { backgroundColor: colors.card, borderColor: colors.hairline },
                            pressed && styles.pressed,
                          ]}
                        >
                          <AppText variant="caption" tone="secondary" style={styles.boldText}>
                            打个气
                          </AppText>
                          <PetalBurst
                            trigger={burstEvent?.key === singlePartnerReactKey ? burstEvent.seq : 0}
                            tone={burstEvent?.key === singlePartnerReactKey ? burstEvent.tone : 'petal'}
                          />
                        </Pressable>
                      )
                    ) : null}
                  </View>

                  {!meta.joined && meta.canJoin ? (
                    <AppText variant="caption" tone="secondary" style={styles.joinHintIndented}>
                      加入后同步你的进度
                    </AppText>
                  ) : null}

                  {/* 行 2：双人并排双轨 / 多人紧凑双列进度轨 */}
                  <View style={[styles.tracksGrid, multiTrack && styles.tracksGridDual]}>
                    {participants.map((participant) => {
                      const isMe = participant.memberId === activeNest.me;
                      const alias = isMe ? '我' : memberAliasOf(activeNest, participant.memberId);
                      const status = formatTrackStatus(participant, row);
                      const partnerOrder = isMe
                        ? -1
                        : Math.max(
                            0,
                            otherParticipants.findIndex((p) => p.memberId === participant.memberId),
                          );
                      const dotColor = isMe
                        ? colors.primary
                        : partnerDotSwatches[partnerOrder % partnerDotSwatches.length]!;
                      const reactKey = `${row.id}:${participant.memberId}`;
                      const sendingQuick = quickReactKey === reactKey;
                      const valueColor =
                        status.pct >= 100 && !status.paused
                          ? colors.emphasis
                          : status.pct === 0 || status.paused
                            ? colors.textSecondary
                            : colors.text;

                      return (
                        <View
                          key={participant.memberId}
                          style={
                            participants.length === 1
                              ? styles.trackCellFull
                              : participants.length === 2
                                ? styles.trackCellHalf
                                : styles.trackCellMulti
                          }
                        >
                          <Pressable
                            disabled={status.paused && !isMe}
                            accessibilityRole="button"
                            accessibilityLabel={isMe ? `查看我的项目 ${meta.title}` : `和${alias}互动`}
                            accessibilityValue={{ text: status.text }}
                            onPress={() => {
                              if (status.paused && isMe) {
                                overlay.toast('正在自动同步，请稍后刷新');
                                return;
                              }
                              if (isMe) {
                                openProjectTarget(activeNest.id, row.id);
                              } else {
                                openPartnerInteract(participant);
                              }
                            }}
                            style={({ pressed }) => [styles.trackPress, pressed && styles.pressed]}
                          >
                            <View style={styles.trackMeta}>
                              <View style={styles.trackWhoRow}>
                                <View style={[styles.trackDot, { backgroundColor: dotColor }]} />
                                <AppText
                                  variant="caption"
                                  color={colors.text}
                                  numberOfLines={1}
                                  style={styles.trackWhoText}
                                >
                                  {alias}
                                </AppText>
                              </View>
                              <AppText variant="numberS" color={valueColor} style={styles.trackValue}>
                                {status.text}
                              </AppText>
                            </View>

                            <View style={[styles.trackBarBg, { backgroundColor: colors.weak }]}>
                              <View
                                style={[
                                  styles.trackBarFill,
                                  {
                                    width: `${status.paused ? 0 : status.pct}%`,
                                    backgroundColor: dotColor,
                                  },
                                ]}
                              />
                            </View>
                          </Pressable>

                          {multiPartner && !isMe && !status.paused && status.pct > 0 ? (
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel={status.pct >= 100 ? `给${alias}送花` : `给${alias}加油`}
                              hitSlop={4}
                              disabled={sendingQuick || state.offline}
                              onPress={() => void handleQuickReact(activeNest, row, participant, status.pct >= 100)}
                              style={({ pressed }) => [
                                styles.miniTrackPill,
                                { backgroundColor: status.pct >= 100 ? colors.tabPill : colors.accentSoft },
                                pressed && styles.pressed,
                              ]}
                            >
                              {sendingQuick ? (
                                <ActivityIndicator
                                  size="small"
                                  color={status.pct >= 100 ? colors.emphasis : colors.primary}
                                />
                              ) : status.pct >= 100 ? (
                                <>
                                  <SpotIllustration spot="poppy" size={13} />
                                  <AppText variant="micro" color={colors.emphasis} style={styles.boldText}>
                                    送花
                                  </AppText>
                                </>
                              ) : (
                                <AppText variant="micro" color={colors.primary} style={styles.boldText}>
                                  加油
                                </AppText>
                              )}
                              <PetalBurst
                                trigger={burstEvent?.key === reactKey ? burstEvent.seq : 0}
                                tone={status.pct >= 100 ? 'petal' : 'moss'}
                                count={6}
                                radius={26}
                              />
                            </Pressable>
                          ) : null}
                        </View>
                      );
                    })}
                  </View>
                </View>
              );
            })}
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
  metaDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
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
  projectGroup: {
    paddingVertical: 13,
    gap: 8,
  },
  groupHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  groupTitlePress: {
    flex: 1,
    minWidth: 0,
  },
  groupTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minWidth: 0,
  },
  privateIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  groupTitle: {
    flex: 1,
    fontWeight: '600',
  },
  actionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    minHeight: 30,
    paddingHorizontal: 11,
    borderRadius: 15,
    flexShrink: 0,
  },
  nudgePill: {
    borderWidth: StyleSheet.hairlineWidth,
  },
  disabledPill: {
    opacity: 0.45,
  },
  joinHintIndented: {
    paddingLeft: 44,
    marginTop: -4,
  },
  tracksGrid: {
    paddingLeft: 44,
  },
  tracksGridDual: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: 14,
    rowGap: 10,
  },
  trackCellFull: {
    width: '100%',
  },
  trackCellHalf: {
    flex: 1,
    minWidth: 0,
  },
  trackCellMulti: {
    width: '47%',
    flexGrow: 1,
  },
  trackPress: {
    gap: 5,
    paddingVertical: 3,
  },
  trackMeta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    columnGap: 6,
    rowGap: 2,
  },
  trackWhoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexShrink: 1,
  },
  trackDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  trackWhoText: {
    fontWeight: '600',
  },
  trackValue: {
    fontVariant: ['tabular-nums'],
  },
  trackBarBg: {
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
  },
  trackBarFill: {
    height: '100%',
    borderRadius: 2,
  },
  miniTrackPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 8,
    minHeight: 24,
    borderRadius: 12,
    marginTop: 4,
  },
  pressed: {
    opacity: 0.65,
  },
});
