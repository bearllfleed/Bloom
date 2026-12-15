/**
 * 我的（第 1 期 1-8 基础版）：头像昵称、陪伴天数、打卡记录与关于入口；开发版附带开发工具。
 * 第 2、3 期在列表中追加心情手账、提醒检查、备份与恢复、偏好设置。
 */
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { trustCopy } from '@/copy/common';
import { backupCopy, mePhaseCopy } from '@/copy/phase2';
import { meCopy } from '@/copy/project';
import { useLiveQuery } from '@/features/common/useLiveQuery';
import { accountClient, useAccountState } from '@/features/dazi/account/useAccountClient';
import { daziTrustCopy, isDaziEnabled } from '@/features/dazi/gate';
import { useNestState } from '@/features/dazi/nest/useNestClient';
import { openProfileSheet } from '@/features/settings/ProfileSheet';
import { isDevToolsEnabled } from '@/platform/appVariant';
import { haptics } from '@/platform/haptics';
import { kv } from '@/platform/kv';
import { notifications } from '@/platform/notifications';
import { backupService } from '@/services/backupService';
import { companionDays } from '@/services/lifecycleService';
import { usePrefs } from '@/stores/prefsStore';
import { AppText } from '@/ui/components/AppText';
import { DotPaper } from '@/ui/components/DotPaper';
import { ListRow } from '@/ui/components/ListRow';
import { StickerCard } from '@/ui/components/StickerCard';
import { DuoduoAvatar } from '@/ui/illustrations/DuoduoAvatar';
import type { DuoduoMood } from '@/ui/illustrations/Duoduo';
import { useIdleMotion } from '@/ui/motion/idle';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { duration, inset, space, spring } from '@/ui/tokens';

const reactions: DuoduoMood[] = ['sleepy', 'surprised', 'puzzled', 'cheer'];

function Companion({ avatarId, days }: { avatarId: string; days: number }) {
  const active = useIdleMotion();
  const [mood, setMood] = useState<DuoduoMood>('happy');
  const sequence = useRef(0);
  const bounce = useSharedValue(0);
  const style = useAnimatedStyle(() => ({
    transform: [{ rotate: `${bounce.value * -10}deg` }, { scale: 1 + bounce.value * 0.12 }],
  }));
  useEffect(() => {
    if (!active) {
      bounce.value = 0;
      setMood('happy');
      return;
    }
    if (![30, 100, 365].includes(days) || kv.getString('companionMilestone') === String(days)) return;
    kv.setString('companionMilestone', String(days));
    setMood('cheer');
    bounce.value = withSequence(
      withTiming(1, { duration: duration.base }),
      withTiming(-0.5, { duration: duration.base }),
      withSpring(0, spring.bouncy),
    );
  }, [active, days, bounce]);
  useEffect(() => {
    if (mood === 'happy') return;
    const timer = setTimeout(
      () => {
        setMood('happy');
        sequence.current = 0;
      },
      mood === 'sleepy' ? duration.base : 900,
    );
    return () => clearTimeout(timer);
  }, [mood]);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="和朵朵打招呼"
      onPress={() => {
        haptics.selection();
        setMood(reactions[sequence.current++ % reactions.length]);
        if (active)
          bounce.value = withSequence(withTiming(0.65, { duration: duration.fast }), withSpring(0, spring.gentle));
      }}
    >
      <Animated.View style={style}>
        <DuoduoAvatar avatarId={avatarId} size={56} mood={mood} />
      </Animated.View>
    </Pressable>
  );
}

function DaziMeRow({ onPress }: { onPress: () => void }) {
  const nestState = useNestState();
  return (
    <ListRow
      icon="share"
      label="测试小窝"
      value={nestState.connected ? `${nestState.nests.length} 个小窝` : '搭子体验'}
      valueTone="link"
      onPress={onPress}
    />
  );
}

function DaziAccountMeRow({ onPress }: { onPress: () => void }) {
  const accountState = useAccountState();
  useEffect(() => {
    void accountClient.restore();
  }, []);
  const value = !accountState.configured
    ? '未配置'
    : accountState.restoring
      ? '恢复中…'
      : accountState.identity
        ? accountState.identity.maskedEmail
        : '找回小窝';
  return (
    <ListRow
      icon="lock"
      label="搭子账号"
      value={value}
      valueTone={accountState.identity ? 'link' : 'secondary'}
      onPress={onPress}
      showDivider
    />
  );
}

export default function MeScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { colors } = useTheme();
  const nickname = usePrefs((s) => s.nickname);
  const avatarId = usePrefs((s) => s.avatarId);
  const days = useLiveQuery(companionDays, [], ['clock']);
  const backup = useLiveQuery(() => backupService.status(), [], ['backup', 'clock']);
  const [reminderProblem, setReminderProblem] = useState(false);
  useEffect(() => {
    void notifications.permission().then((state) => setReminderProblem(state !== 'granted'));
  }, []);

  return (
    <DotPaper style={{ paddingTop: insets.top }}>
      <ScrollView contentContainerStyle={styles.content}>
        <StickerCard>
          <View style={styles.profile}>
            <Companion avatarId={avatarId} days={days} />
            <View style={styles.profileText}>
              <AppText variant="title2" numberOfLines={1} tone={nickname ? 'primary' : 'muted'}>
                {nickname || meCopy.noNickname}
              </AppText>
              <AppText variant="caption" tone="secondary">
                {meCopy.companion(days)}
              </AppText>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={meCopy.edit}
              hitSlop={8}
              onPress={openProfileSheet}
              style={[styles.editButton, { backgroundColor: colors.accentSofter }]}
            >
              <AppText variant="callout" tone="link">
                {meCopy.edit}
              </AppText>
            </Pressable>
          </View>
        </StickerCard>

        <StickerCard padding={0}>
          {isDaziEnabled() ? (
            <>
              <DaziMeRow onPress={() => router.push('/dazi')} />
              <DaziAccountMeRow onPress={() => router.push('/dazi/account')} />
            </>
          ) : null}
          <ListRow
            icon="history"
            label={meCopy.history}
            onPress={() => router.push('/history')}
            showDivider={isDaziEnabled()}
          />
          <ListRow icon="note" label={mePhaseCopy.moods} onPress={() => router.push('/mood')} showDivider />
          <ListRow
            icon="bell"
            label={mePhaseCopy.reminders}
            value={reminderProblem ? '●' : undefined}
            valueTone="warning"
            onPress={() => router.push('/settings/reminders')}
            showDivider
          />
          <ListRow
            icon="cloud"
            label={mePhaseCopy.backup}
            value={backup.due ? backupCopy.due : backup.label}
            valueTone={backup.due ? 'warning' : 'secondary'}
            onPress={() => router.push('/settings/backup')}
            showDivider
          />
          <ListRow
            icon="settings"
            label={mePhaseCopy.preferences}
            onPress={() => router.push('/settings/preferences')}
            showDivider
          />
          <ListRow icon="star" label={meCopy.about} onPress={() => router.push('/settings/about')} showDivider />
        </StickerCard>

        {isDevToolsEnabled ? (
          <>
            <AppText variant="caption" tone="muted" style={styles.sectionLabel}>
              {meCopy.devTools}
            </AppText>
            <StickerCard padding={0}>
              <ListRow icon="settings" label="组件陈列" onPress={() => router.push('/dev/gallery')} />
              <ListRow icon="photo" label="图标陈列" onPress={() => router.push('/dev/icons')} showDivider />
              <ListRow icon="hourglass" label="时间旅行" onPress={() => router.push('/dev/time-travel')} showDivider />
            </StickerCard>
          </>
        ) : null}

        <AppText variant="caption" tone="muted" align="center" style={styles.trust}>
          {isDaziEnabled() ? daziTrustCopy.localWithDazi : trustCopy.localOnly}
        </AppText>
      </ScrollView>
    </DotPaper>
  );
}

const styles = StyleSheet.create({
  content: { padding: inset.page, gap: space.lg, paddingBottom: space.giant },
  profile: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  profileText: { flex: 1, gap: 2 },
  editButton: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 16 },
  sectionLabel: { marginLeft: 4, marginBottom: -8 },
  trust: { marginTop: space.lg },
});
