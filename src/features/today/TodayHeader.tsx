/**
 * 今日页顶栏：问候语 + 日期，右侧打卡记录与新建按钮。
 */
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { formatMonthDayWeekday } from '@/domain/date';
import type { LocalDate } from '@/domain/types';
import { greeting } from '@/copy/encouragement';
import { todayCopy } from '@/copy/today';
import { clock } from '@/platform/clock';
import { usePrefs } from '@/stores/prefsStore';
import { AppText } from '@/ui/components/AppText';
import { RoundIconButton } from '@/ui/components/TopBar';
import { inset, screenLayer, space } from '@/ui/tokens';

export const TODAY_HEADER_HEIGHT = 64;

export function TodayHeader({ today }: { today: LocalDate }) {
  const router = useRouter();
  const nickname = usePrefs((s) => s.nickname);
  const hour = new Date(clock.now()).getHours();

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
      <RoundIconButton icon="history" label={todayCopy.history} onPress={() => router.push('/history')} />
      <RoundIconButton icon="plus" label={todayCopy.newProject} onPress={() => router.push('/project/new')} />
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
});
