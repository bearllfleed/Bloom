/**
 * 今日页品牌顶栏（方案 3 连续交接 + 方案 6 随窗景取色收敛）：
 * - 位于窗景顶部时自动取今日窗景暖光墙面色（深色取夜窗深青），悬浮液态玻璃按钮清晰不叠玻璃；
 * - 向上滚动越过窗景时，背景平滑过渡回连续暖纸/深青，同时「日芽」字标与短日期标题丝滑交叉淡入上移；
 * - 向下轻拉越界时品牌标志柔和微放大；保留对无 scrollY 静态 compact 调用的完全兼容。
 */
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  type SharedValue,
} from 'react-native-reanimated';

import { formatMonthDayWeekday } from '@/domain/date';
import type { LocalDate } from '@/domain/types';
import { todayCopy } from '@/copy/today';
import { useT } from '@/i18n';
import { AppText } from '@/ui/components/AppText';
import { useMotionReduced } from '@/ui/motion';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset, screenLayer } from '@/ui/tokens';
import { sceneCoverThemeOf, type WindowSceneKind } from '@/ui/windowJournal/assets';
import { GlassGroup, GlassSurface } from '@/ui/windowJournal/GlassSurface';
import { JournalIcon } from '@/ui/windowJournal/NavIcons';
import { SproutMark } from '@/ui/windowJournal/SproutMark';

export const TODAY_HEADER_HEIGHT = 62;

export type TodayViewMode = 'personal' | 'nest';

export interface TodayHeaderProps {
  today: LocalDate;
  /** 选中日期（紧凑顶栏时显示） */
  selectedDate?: LocalDate;
  /** 滚过窗景后显示紧凑短日期（同时决定无障碍标题朗读） */
  compact?: boolean;
  /** 连续滚动偏移量：提供时启用封面取色收敛与连续交叉过渡 */
  scrollY?: SharedValue<number>;
  /** 窗景滚出距离（pt），默认 170 */
  collapseAt?: number;
  /** 顶部安全区高度（沉浸吸顶模式使用） */
  topInset?: number;
  /** 取色来源窗景类型 */
  sceneKind?: WindowSceneKind;
  /** 兼容旧调用签名 */
  mode?: TodayViewMode;
  showNestActions?: boolean;
  hasUnreadMessages?: boolean;
  onPressInbox?: () => void;
  onPressMenu?: () => void;
}

export function TodayHeader({
  today,
  selectedDate,
  compact = false,
  scrollY,
  collapseAt = 170,
  topInset = 0,
  sceneKind = 'today',
}: TodayHeaderProps) {
  const router = useRouter();
  const { colors, scheme } = useTheme();
  const { t } = useT('today');
  const appName = t('appName', { ns: 'common' });
  const reduced = useMotionReduced();
  const { width } = useWindowDimensions();
  const sidePad = width < 360 ? inset.compactPage : inset.page;
  const coverTone = sceneCoverThemeOf(sceneKind, scheme);
  const threshold = Math.max(48, collapseAt);

  const fallbackScrollY = useSharedValue(compact ? threshold : 0);
  const activeScrollY = scrollY ?? fallbackScrollY;
  const brandWidth = useSharedValue(0);
  const immersive = Boolean(scrollY);

  const surfaceStyle = useAnimatedStyle(() => {
    if (!immersive) {
      return { backgroundColor: colors.background };
    }
    const progress = interpolate(activeScrollY.value, [0, threshold], [0, 1], Extrapolation.CLAMP);
    return {
      backgroundColor: interpolateColor(progress, [0, 1], [coverTone.topTint, colors.background]),
    };
  });

  const hairlineStyle = useAnimatedStyle(() => {
    if (!immersive) {
      return { opacity: compact ? 1 : 0 };
    }
    return {
      opacity: interpolate(activeScrollY.value, [threshold * 0.72, threshold], [0, 1], Extrapolation.CLAMP),
    };
  });

  const brandStyle = useAnimatedStyle(() => {
    if (!immersive) {
      return { opacity: compact ? 0 : 1, transform: [{ translateX: 0 }, { translateY: 0 }, { scale: 1 }] };
    }
    const opacity = interpolate(activeScrollY.value, [threshold * 0.48, threshold * 0.88], [1, 0], Extrapolation.CLAMP);
    if (reduced) {
      return { opacity, transform: [{ translateX: 0 }, { translateY: 0 }, { scale: 1 }] };
    }
    const translateY = interpolate(
      activeScrollY.value,
      [threshold * 0.48, threshold * 0.88],
      [0, -6],
      Extrapolation.CLAMP,
    );
    const scale = interpolate(activeScrollY.value, [-72, 0, threshold * 0.88], [1.04, 1, 0.96], Extrapolation.CLAMP);
    const translateX = -((1 - scale) * brandWidth.value) / 2;
    return {
      opacity,
      transform: [{ translateX }, { translateY }, { scale }],
    };
  });

  const compactDateStyle = useAnimatedStyle(() => {
    if (!immersive) {
      return { opacity: compact ? 1 : 0, transform: [{ translateY: 0 }] };
    }
    const opacity = interpolate(activeScrollY.value, [threshold * 0.64, threshold], [0, 1], Extrapolation.CLAMP);
    const translateY = reduced
      ? 0
      : interpolate(activeScrollY.value, [threshold * 0.64, threshold], [6, 0], Extrapolation.CLAMP);
    return {
      opacity,
      transform: [{ translateY }],
    };
  });

  const brandColor = immersive ? coverTone.ink : colors.primary;

  return (
    <Animated.View
      style={[
        styles.root,
        immersive && styles.floatingRoot,
        {
          paddingTop: topInset,
          paddingHorizontal: sidePad,
        },
        surfaceStyle,
      ]}
    >
      <View style={styles.barInner}>
        <View style={styles.brandWrap}>
          {immersive ? (
            <>
              <Animated.View
                pointerEvents="none"
                style={[styles.brandOverlay, brandStyle]}
                onLayout={(e) => {
                  brandWidth.value = e.nativeEvent.layout.width;
                }}
              >
                <View
                  style={styles.brandRow}
                  accessible={!compact}
                  accessibilityRole={!compact ? 'header' : undefined}
                  accessibilityLabel={!compact ? appName : undefined}
                >
                  <SproutMark size={27} color={brandColor} />
                  <AppText variant="brand" color={brandColor} style={styles.brandText}>
                    {appName}
                  </AppText>
                </View>
              </Animated.View>
              <Animated.View pointerEvents="none" style={[styles.brandOverlay, compactDateStyle]}>
                <AppText
                  variant="title2"
                  color={colors.text}
                  numberOfLines={1}
                  accessibilityRole={compact ? 'header' : undefined}
                >
                  {formatMonthDayWeekday(selectedDate ?? today)}
                </AppText>
              </Animated.View>
            </>
          ) : compact ? (
            <AppText variant="title2" color={colors.text} numberOfLines={1} accessibilityRole="header">
              {formatMonthDayWeekday(selectedDate ?? today)}
            </AppText>
          ) : (
            <View style={styles.brandRow} accessible accessibilityRole="header" accessibilityLabel={appName}>
              <SproutMark size={27} color={brandColor} />
              <AppText variant="brand" color={colors.primary} style={styles.brandText}>
                {appName}
              </AppText>
            </View>
          )}
        </View>

        <GlassGroup spacing={8} style={styles.tools}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={todayCopy.newProject}
            onPress={() => router.push('/project/new')}
            hitSlop={4}
            style={({ pressed }) => [styles.toolBtn, pressed && styles.pressed]}
          >
            <GlassSurface variant="lightCircle" borderRadius={20} isInteractive style={styles.toolGlass}>
              <JournalIcon name="plus" size={20} color={colors.primary} />
            </GlassSurface>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('header.me')}
            onPress={() => router.push('/me')}
            hitSlop={4}
            style={({ pressed }) => [styles.toolBtn, pressed && styles.pressed]}
          >
            <GlassSurface variant="lightCircle" borderRadius={20} isInteractive style={styles.toolGlass}>
              <JournalIcon name="me" size={19} color={colors.text} />
            </GlassSurface>
          </Pressable>
        </GlassGroup>
      </View>

      <Animated.View
        pointerEvents="none"
        style={[styles.hairline, { backgroundColor: colors.hairline }, hairlineStyle]}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: {
    zIndex: screenLayer.header,
  },
  floatingRoot: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  barInner: {
    minHeight: TODAY_HEADER_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brandWrap: {
    flex: 1,
    minHeight: 40,
    justifyContent: 'center',
  },
  brandOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    justifyContent: 'center',
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  brandText: {
    includeFontPadding: false,
  },
  tools: {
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
  },
  toolGlass: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hairline: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: StyleSheet.hairlineWidth,
  },
  pressed: {
    opacity: 0.72,
  },
});
