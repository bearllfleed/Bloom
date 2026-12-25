/**
 * 时间旅行提示条：开发版开启模拟时间后，全局顶部显示柠檬色细条，防止忘记关闭。
 */
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { formatClock, formatMonthDay } from '@/domain/date';
import { useT } from '@/i18n';
import { isDevToolsEnabled } from '@/platform/appVariant';
import { clock } from '@/platform/clock';
import { AppText } from '@/ui/components/AppText';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { projectColors } from '@/ui/tokens/projectColors';

export function TimeTravelBanner() {
  const { colors } = useTheme();
  const { t, locale } = useT('common');
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [simulated, setSimulated] = useState(() => isDevToolsEnabled && clock.isSimulated());
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!isDevToolsEnabled) return;
    return clock.subscribe(() => {
      setSimulated(clock.isSimulated());
      setTick((n) => n + 1);
    });
  }, []);

  if (!isDevToolsEnabled || !simulated) return null;

  void tick;
  const label = `${formatMonthDay(clock.today(), locale)} ${formatClock(clock.now())}`;

  return (
    <Pressable
      onPress={() => router.push('/dev/time-travel')}
      style={[
        styles.bar,
        { paddingTop: insets.top, backgroundColor: projectColors.lemon.tint, borderBottomColor: colors.hairline },
      ]}
      accessibilityRole="button"
      accessibilityLabel={t('a11y.timeTravel', { label })}
    >
      <View style={styles.inner}>
        <AppText variant="caption" color="#1A1D1C">
          {t('timeTravel.simulated', { label })}
        </AppText>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: { borderBottomWidth: StyleSheet.hairlineWidth },
  inner: { height: 28, alignItems: 'center', justifyContent: 'center' },
});
