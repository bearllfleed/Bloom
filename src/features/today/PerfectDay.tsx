/**
 * 全部完成庆祝：微光落入日历 + 顶部浮动横幅。
 * 横幅 4 秒后自动收起，点一下或上滑可提前关闭。减弱动态时只显示横幅。
 */
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  SlideInUp,
  SlideOutUp,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { moodCopy } from '@/copy/phase3';
import { todayCopy } from '@/copy/today';
import { useLiveQuery } from '@/features/common/useLiveQuery';
import { writeMoodPath } from '@/features/mood/links';
import { clock } from '@/platform/clock';
import { moodService } from '@/services/moodService';
import { AppText } from '@/ui/components/AppText';
import { FlowerGlyph } from '@/ui/components/FlowerMark';
import { useMotionReduced } from '@/ui/motion';
import { useAppActive, useScreenActive, useScreenActiveEffect, useScreenActiveSource } from '@/ui/motion/idle';
import { idleMotionAllowed } from '@/ui/motion/idleState';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { duration, hitTarget, inset, radius, screenLayer, shadow, spring } from '@/ui/tokens';

import { useCelebration } from './celebration';
import { TODAY_HEADER_HEIGHT } from './TodayHeader';

const BANNER_MS = 4000;

interface FlightPath {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  color: string;
}

export function useDayFlight() {
  const root = useRef<ComponentRef<typeof View>>(null);
  const mark = useRef<ComponentRef<typeof View>>(null);
  const reduced = useMotionReduced();
  const appActive = useAppActive();
  const screen = useScreenActiveSource();
  const insets = useSafeAreaInsets();
  const [path, setPath] = useState<FlightPath | null>(null);
  const generation = useRef(0);
  const cancel = useCallback(() => {
    generation.current++;
    setPath(null);
  }, []);
  useScreenActiveEffect(
    (screenActive) => {
      if (!idleMotionAllowed(reduced, appActive, screenActive)) cancel();
    },
    [appActive, cancel, reduced],
  );
  useEffect(() => {
    if (!path) return;
    const timer = setTimeout(cancel, 820);
    return () => clearTimeout(timer);
  }, [cancel, path]);
  const start = useCallback(
    (card: ComponentRef<typeof View>, color: string) => {
      if (!idleMotionAllowed(reduced, appActive, screen.isActive()) || !mark.current || !root.current) return;
      const token = ++generation.current;
      root.current.measureInWindow((left, top, width, height) => {
        mark.current?.measureInWindow((markX, markY, markWidth, markHeight) => {
          const toX = markX + markWidth / 2 - left;
          const toY = markY + markHeight / 2 - top;
          if (
            !markWidth ||
            toX < inset.page ||
            toX > width - inset.page ||
            toY < insets.top + TODAY_HEADER_HEIGHT ||
            toY > height
          )
            return;
          card.measureInWindow((cardX, cardY, cardWidth, cardHeight) => {
            if (token !== generation.current || !cardWidth) return;
            const fromX = cardX + cardWidth - inset.card - 26 - left;
            const fromY = cardY + cardHeight / 2 - top;
            if (fromY > height || fromY <= toY) return;
            setPath({ fromX, fromY, toX, toY, color });
          });
        });
      });
    },
    [appActive, insets.top, reduced, screen],
  );
  return { root, mark, start, cancel, path };
}

function DayFlight({ path }: { path: FlightPath }) {
  const progress = useSharedValue(0);
  useEffect(() => {
    progress.value = withDelay(duration.fast, withTiming(1, { duration: 600, easing: Easing.inOut(Easing.quad) }));
  }, [progress]);
  const style = useAnimatedStyle(() => {
    const phase = progress.value;
    const arc = Math.sin(phase * Math.PI);
    return {
      opacity: Math.min(1, phase * 12, (1 - phase) * 10),
      transform: [
        { translateX: path.fromX + (path.toX - path.fromX) * phase - arc * 24 },
        { translateY: path.fromY + (path.toY - path.fromY) * phase - arc * Math.min(54, (path.fromY - path.toY) / 4) },
        { scale: 0.8 + arc * 0.55 },
      ],
    };
  });
  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.spark, { backgroundColor: path.color, borderColor: `${path.color}44` }, style]}
    />
  );
}

function Banner({ onClose }: { onClose: () => void }) {
  const reduced = useMotionReduced();
  const hasTodayMood = useLiveQuery(() => moodService.hasForDate(clock.today()), [], ['moods', 'clock']);
  const router = useRouter();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const pan = usePanGesture({
    activeOffsetY: [-10, 10],
    onDeactivate: (e) => {
      'worklet';
      if (e.translationY < -16) scheduleOnRN(onClose);
    },
  });
  const writeMood = () => {
    onClose();
    router.push(writeMoodPath(clock.today()));
  };
  return (
    <GestureDetector gesture={pan}>
      <Animated.View
        entering={
          reduced
            ? undefined
            : SlideInUp.springify()
                .damping(spring.gentle.damping)
                .stiffness(spring.gentle.stiffness)
                .mass(spring.gentle.mass)
        }
        exiting={
          reduced
            ? undefined
            : SlideOutUp.springify()
                .damping(spring.soft.damping)
                .stiffness(spring.soft.stiffness)
                .mass(spring.soft.mass)
        }
        style={[styles.banner, { top: insets.top, backgroundColor: colors.card, shadowColor: colors.shadow }]}
      >
        <View style={styles.bannerInner}>
          <Pressable accessibilityRole="button" onPress={onClose} style={styles.bannerMain}>
            <FlowerGlyph size={28} petal={colors.accent} outlined />
            <AppText variant="title3" tone="link" numberOfLines={1} style={styles.bannerText}>
              {todayCopy.perfectBanner}
            </AppText>
          </Pressable>
          <Pressable accessibilityRole="button" hitSlop={8} style={styles.moodAction} onPress={writeMood}>
            <AppText variant="callout" tone="secondary">
              {hasTodayMood ? moodCopy.editDay : moodCopy.remember}
            </AppText>
          </Pressable>
        </View>
      </Animated.View>
    </GestureDetector>
  );
}

export function PerfectDayLayer({ flight }: { flight: FlightPath | null }) {
  const active = useAppActive();
  const focused = useScreenActive();
  const reduced = useMotionReduced();
  const fullToken = useCelebration((s) => s.fullToken);
  const seen = useRef(fullToken);
  const [banner, setBanner] = useState(false);

  useEffect(() => {
    if (!active || !focused) {
      seen.current = fullToken;
      setBanner(false);
      return;
    }
    if (fullToken === seen.current) return;
    seen.current = fullToken;
    setBanner(true);
    const bannerTimer = setTimeout(() => setBanner(false), BANNER_MS);
    return () => {
      clearTimeout(bannerTimer);
    };
  }, [active, focused, fullToken]);

  return (
    <View style={[StyleSheet.absoluteFill, styles.layer]} pointerEvents="box-none">
      {flight && active && focused && !reduced ? <DayFlight path={flight} /> : null}
      {banner ? <Banner onClose={() => setBanner(false)} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  layer: { zIndex: screenLayer.overlay },
  spark: { position: 'absolute', left: -6, top: -6, width: 12, height: 12, borderRadius: 6, borderWidth: 2 },
  banner: {
    position: 'absolute',
    left: inset.page,
    right: inset.page,
    borderRadius: radius.card,
    shadowOffset: { width: 0, height: shadow.lifted.offsetY / 2 },
    shadowRadius: shadow.lifted.blur / 2,
    shadowOpacity: shadow.lifted.opacity,
    elevation: 6,
  },
  bannerInner: {
    minHeight: TODAY_HEADER_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: inset.card,
  },
  bannerMain: { flex: 1, minHeight: hitTarget, flexDirection: 'row', alignItems: 'center', gap: 10 },
  bannerText: { flexShrink: 1 },
  moodAction: { minHeight: hitTarget, justifyContent: 'center' },
});
