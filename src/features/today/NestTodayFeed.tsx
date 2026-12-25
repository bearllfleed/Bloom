/**
 * 今日页与搭子小窝的轻量联动：
 * - 「我的」卡片小头像热区弹窗
 * - 「我的」页今日互动动态提示条
 * - 非阻塞碰爪反馈（不覆盖/不干扰撤销条，同窝同日不重复提示）
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated';

import type { Nest, NestMessage, NestState, Pet } from '@/domain/dazi/nest';
import type { LocalDate, ProjectEntity } from '@/domain/types';
import { formatMessageBody, memberAliasOf } from '@/features/dazi/nest/copy';
import { NestPetAvatar } from '@/features/dazi/project/NestPetAvatar';
import { openNestProjects } from '@/features/dazi/project/NestProjects';
import { useT } from '@/i18n';
import { events } from '@/services/events';
import { getDayRecords } from '@/services/queries';
import { overlay } from '@/stores/overlayQueue';
import { AppText } from '@/ui/components/AppText';
import { CandyButton } from '@/ui/components/CandyButton';
import { ListRow } from '@/ui/components/ListRow';
import { StickerCard } from '@/ui/components/StickerCard';
import { Icon } from '@/ui/icons/Icon';
import { useMotionReduced } from '@/ui/motion';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, radius, screenLayer, space } from '@/ui/tokens';

import type { LinkedNestBadge } from './TodayCard';

const PAW_BANNER_DURATION_MS = 3200;

export function formatNestMessageText(message: NestMessage, nest: Nest): string {
  const sender = memberAliasOf(nest, message.from);
  return `${sender}${formatMessageBody(message, nest.petName)}`;
}

export interface TodayActivityItem {
  nest: Nest;
  message: NestMessage;
  text: string;
}

export function pickLatestTodayActivity(
  state: NestState,
  today: LocalDate,
  isSeen: (id: string) => boolean,
): TodayActivityItem | null {
  if (!state.connected || state.offline) return null;
  for (const nest of state.nests) {
    const message = nest.messages.find((m) => m.date === today && !m.read && !isSeen(m.id));
    if (message) {
      return { nest, message, text: formatNestMessageText(message, nest) };
    }
  }
  return null;
}

export function hasUnseenNestMessages(state: NestState, today: LocalDate, isSeen: (id: string) => boolean): boolean {
  if (!state.connected || state.offline) return false;
  return state.nests.some((nest) => nest.messages.some((m) => m.date === today && !m.read && !isSeen(m.id)));
}

export function buildLinkedNestsMap(state: NestState): Map<string, LinkedNestBadge[]> {
  const map = new Map<string, LinkedNestBadge[]>();
  if (!state.connected) return map;
  const nestById = new Map(state.nests.map((nest) => [nest.id, nest]));
  for (const binding of state.bindings) {
    if (binding.stopped) continue;
    const nest = nestById.get(binding.nestId);
    if (!nest) continue;
    const list = map.get(binding.projectId);
    const badge: LinkedNestBadge = {
      id: nest.id,
      name: nest.name,
      pet: nest.pet,
      petName: nest.petName,
    };
    if (!list) {
      map.set(binding.projectId, [badge]);
    } else if (!list.some((existing) => existing.id === badge.id)) {
      list.push(badge);
    }
  }
  return map;
}

function LinkedNestsSheetContent({
  project,
  linkedNests,
  onOpenNest,
  close,
}: {
  project: ProjectEntity;
  linkedNests: readonly LinkedNestBadge[];
  onOpenNest: (nestId: string) => void;
  close: () => void;
}) {
  const { t } = useT('today');
  return (
    <View style={styles.sheet}>
      <AppText variant="title3" accessibilityRole="header">
        {t('nestFeed.sheetTitle', { name: project.name })}
      </AppText>
      <StickerCard padding={0}>
        {linkedNests.map((nest, index) => (
          <ListRow
            key={nest.id}
            label={nest.name}
            value={t('nestFeed.viewProgress')}
            valueTone="link"
            showDivider={index > 0}
            right={
              <View style={styles.rowRight}>
                <NestPetAvatar pet={nest.pet} size={24} />
              </View>
            }
            onPress={() => {
              close();
              onOpenNest(nest.id);
            }}
          />
        ))}
      </StickerCard>
      <CandyButton
        label={t('nestFeed.manageLinks')}
        variant="secondary"
        onPress={() => {
          close();
          openNestProjects({ mode: 'share', projectId: project.id });
        }}
      />
    </View>
  );
}

export function openLinkedNestsSheet(
  project: ProjectEntity,
  linkedNests: readonly LinkedNestBadge[],
  onOpenNest: (nestId: string) => void,
): void {
  if (linkedNests.length === 0) return;
  overlay.openSheet((close) => (
    <LinkedNestsSheetContent project={project} linkedNests={linkedNests} onOpenNest={onOpenNest} close={close} />
  ));
}

export function NestActivityBanner({ activity, onPress }: { activity: TodayActivityItem; onPress: () => void }) {
  const { colors } = useTheme();
  const { t } = useT('today');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('nestFeed.activityA11y', { text: activity.text })}
      onPress={onPress}
      style={({ pressed }) => [
        styles.activityBar,
        {
          backgroundColor: colors.accentSofter,
          borderColor: colors.cardEdge,
          opacity: pressed ? 0.72 : 1,
        },
      ]}
    >
      <NestPetAvatar pet={activity.nest.pet} size={24} />
      <AppText variant="callout" numberOfLines={1} style={styles.activityText}>
        {activity.text}
      </AppText>
      <Icon name="chevron-right" size={16} color={colors.link} />
    </Pressable>
  );
}

export interface PawBumpBanner {
  nestId: string;
  petName: string;
  pet: Pet;
}

function hasPeerCompletedRowToday(nest: Nest, rowId: string, today: LocalDate): boolean {
  const row = nest.rows.find((r) => r.id === rowId);
  if (!row) return false;
  if (
    row.participants.some((p) => p.memberId !== nest.me && p.progress?.date === today && p.progress.percent === 100)
  ) {
    return true;
  }
  return nest.pawDate === today && row.participants.length >= 2;
}

export function useNestPawBump(today: LocalDate, state: NestState): PawBumpBanner | null {
  const [banner, setBanner] = useState<PawBumpBanner | null>(null);
  const seenKeysRef = useRef<Set<string>>(new Set());
  const seededRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  const clearBanner = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setBanner(null);
  }, []);

  const showBanner = useCallback(
    (next: PawBumpBanner) => {
      seenKeysRef.current.add(`${next.nestId}:${today}`);
      if (timerRef.current) clearTimeout(timerRef.current);
      setBanner(next);
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        setBanner(null);
      }, PAW_BANNER_DURATION_MS);
    },
    [today],
  );

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  // 初次连接或同步更新时：首次连接做基线去重，后续若同步推来新碰爪且本地确实已完成则触发
  useEffect(() => {
    if (!state.connected) {
      seededRef.current = false;
      clearBanner();
      return;
    }
    if (!seededRef.current) {
      seededRef.current = true;
      for (const nest of state.nests) {
        if (nest.pawDate === today) {
          seenKeysRef.current.add(`${nest.id}:${today}`);
          continue;
        }
        const alreadyBothDone = nest.rows.some((row) => {
          const meDone = row.participants.some(
            (p) => p.memberId === nest.me && p.progress?.date === today && p.progress.percent === 100,
          );
          const peerDone = row.participants.some(
            (p) => p.memberId !== nest.me && p.progress?.date === today && p.progress.percent === 100,
          );
          return meDone && peerDone;
        });
        if (alreadyBothDone) seenKeysRef.current.add(`${nest.id}:${today}`);
      }
      return;
    }
    if (state.offline) return;
    for (const binding of state.bindings) {
      if (binding.stopped) continue;
      const key = `${binding.nestId}:${today}`;
      if (seenKeysRef.current.has(key)) continue;
      const nest = state.nests.find((n) => n.id === binding.nestId);
      if (!nest || !hasPeerCompletedRowToday(nest, binding.rowId, today)) continue;
      const localDone = getDayRecords(binding.projectId, today)?.state.dayCompleted;
      if (localDone) {
        showBanner({ nestId: nest.id, petName: nest.petName, pet: nest.pet });
        break;
      }
    }
  }, [clearBanner, showBanner, state, today]);

  // 本地打卡/撤销事件：完成时立即检查是否达成碰爪；撤销时立即收起当前碰爪条
  useEffect(() => {
    return events.subscribe((event) => {
      if (event.type !== 'checkinChanged' || event.date !== today) return;
      const current = stateRef.current;
      if (!current.connected || current.offline) return;
      const dayRecords = getDayRecords(event.projectId, today);
      const completed = Boolean(dayRecords?.state.dayCompleted);

      if (!completed) {
        const boundNestIds = new Set(
          current.bindings.filter((b) => !b.stopped && b.projectId === event.projectId).map((b) => b.nestId),
        );
        setBanner((prev) => (prev && boundNestIds.has(prev.nestId) ? null : prev));
        return;
      }

      for (const binding of current.bindings) {
        if (binding.stopped || binding.projectId !== event.projectId) continue;
        const key = `${binding.nestId}:${today}`;
        if (seenKeysRef.current.has(key)) continue;
        const nest = current.nests.find((n) => n.id === binding.nestId);
        if (!nest) continue;
        if (hasPeerCompletedRowToday(nest, binding.rowId, today)) {
          showBanner({ nestId: nest.id, petName: nest.petName, pet: nest.pet });
          break;
        }
      }
    });
  }, [showBanner, today]);

  return banner;
}

export function NestPawBanner({ banner }: { banner: PawBumpBanner | null }) {
  const { colors, surfaces } = useTheme();
  const { t } = useT('today');
  const reduced = useMotionReduced();
  if (!banner) return null;

  return (
    <Animated.View
      pointerEvents="none"
      entering={reduced ? undefined : FadeInUp.duration(180)}
      exiting={reduced ? undefined : FadeOutUp.duration(160)}
      style={styles.pawOverlay}
    >
      <View
        accessibilityRole="text"
        accessibilityLabel={t('nestFeed.pawA11y', { petName: banner.petName })}
        style={[
          styles.pawPill,
          {
            backgroundColor: colors.card,
            borderColor: colors.accent,
            boxShadow: surfaces.raised,
          },
        ]}
      >
        <NestPetAvatar pet={banner.pet} size={26} />
        <AppText variant="callout" tone="link" numberOfLines={1}>
          {t('nestFeed.pawBanner', { petName: banner.petName })}
        </AppText>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  sheet: { gap: space.md },
  rowRight: { flexDirection: 'row', alignItems: 'center' },
  activityBar: {
    minHeight: 42,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: inset.card,
    paddingVertical: space.xs,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  activityText: { flex: 1 },
  pawOverlay: {
    position: 'absolute',
    left: inset.page,
    right: inset.page,
    bottom: space.lg,
    alignItems: 'center',
    zIndex: screenLayer.overlay,
  },
  pawPill: {
    borderRadius: radius.pill(44),
    borderWidth: 1.5,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
});
