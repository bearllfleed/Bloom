/**
 * 今日页顶栏：问候语 + 日期，右侧在个人模式下为打卡记录与新建项目，
 * 搭子模式下为铃铛（搭子消息，带未读提示点）与加号（搭子菜单）。
 */
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { formatMonthDayWeekday } from '@/domain/date';
import type { LocalDate } from '@/domain/types';
import { greeting } from '@/copy/encouragement';
import { todayCopy } from '@/copy/today';
import { isDaziEnabled } from '@/features/dazi/gate';
import { clock } from '@/platform/clock';
import { usePrefs } from '@/stores/prefsStore';
import { AppText } from '@/ui/components/AppText';
import { RoundIconButton } from '@/ui/components/TopBar';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, screenLayer, space } from '@/ui/tokens';

export const TODAY_HEADER_HEIGHT = 64;

export type TodayViewMode = 'personal' | 'nest';

export interface TodayHeaderProps {
  today: LocalDate;
  mode?: TodayViewMode;
  hasUnreadMessages?: boolean;
  onPressInbox?: () => void;
  onPressMenu?: () => void;
}

export function TodayHeader({
  today,
  mode = 'personal',
  hasUnreadMessages = false,
  onPressInbox,
  onPressMenu,
}: TodayHeaderProps) {
  const router = useRouter();
  const { colors } = useTheme();
  const nickname = usePrefs((s) => s.nickname);
  const hour = new Date(clock.now()).getHours();
  const daziMode = isDaziEnabled() && mode === 'nest';

  return (
    <View style={styles.root}>
      <View style={styles.text}>
        <AppText variant="title1" numberOfLines={1}>
          {greeting(hour, nickname)}
        </AppText>
        <AppText variant="caption" tone="secondary">
          {formatMonthDayWeekday(today)}
        </AppText>
      </View>
      {daziMode ? (
        <>
          <View style={styles.bellWrap}>
            <RoundIconButton icon="bell" label="搭子消息" onPress={() => onPressInbox?.()} />
            {hasUnreadMessages ? (
              <View
                pointerEvents="none"
                accessibilityLabel="有新的搭子消息"
                style={[styles.unreadDot, { backgroundColor: colors.danger, borderColor: colors.background }]}
              />
            ) : null}
          </View>
          <RoundIconButton icon="plus" label="搭子菜单" onPress={() => onPressMenu?.()} />
        </>
      ) : (
        <>
          <RoundIconButton icon="history" label={todayCopy.history} onPress={() => router.push('/history')} />
          <RoundIconButton icon="plus" label={todayCopy.newProject} onPress={() => router.push('/project/new')} />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    height: TODAY_HEADER_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: inset.page,
    zIndex: screenLayer.header,
  },
  text: { flex: 1, gap: 2 },
  bellWrap: { position: 'relative' },
  unreadDot: {
    position: 'absolute',
    top: 2,
    right: 2,
    width: 9,
    height: 9,
    borderRadius: 4.5,
    borderWidth: 1.5,
  },
});
