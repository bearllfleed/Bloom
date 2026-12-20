/**
 * 展开 / 收起（y-motion accordion）：先量后放的高度过渡 + 内容淡入轻落。
 * - 未稳定展开前，内层以绝对定位脱离外层高度裁切，保证无论外层 height 为 0 还是过渡中间值，
 *   都能准确量到内容真实高度，且展开/收起全程不触发子项逐帧重排；
 * - onLayout 与 useEffect 双向兜底，消除新架构（Fabric）下 onLayout 早于 useEffect 触发导致高度停在 0 的竞态；
 * - phase 驱动外层高度模式与内层文档流同帧切换：稳定展开时外层显式回到 height: 'auto' + overflow: 'visible'，
 *   收起时先同帧切回绝对定位与裁切高度再启动动画，双向无 1 帧塌陷或闪烁；
 * - 收起动画结束后才卸载内容，连点开合可随时打断；减弱动态时不做高度过渡，只做 160ms 淡入淡出。
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { timing, useMotionReduced } from '@/ui/motion';

export interface CollapsibleProps {
  open: boolean;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** 内容容器样式（如子项之间的 gap、展开后的顶部留白） */
  contentStyle?: StyleProp<ViewStyle>;
}

const SLIDE = 8;

type Phase = 'closed' | 'opening' | 'open' | 'closing';

export function Collapsible({ open, children, style, contentStyle }: CollapsibleProps) {
  const reduced = useMotionReduced();
  const [phase, setPhase] = useState<Phase>(open ? 'open' : 'closed');
  const progress = useSharedValue(open ? 1 : 0);
  const measured = useSharedValue(0);

  const openRef = useRef(open);
  const reducedRef = useRef(reduced);
  const measuredRef = useRef(0);
  const openStartedRef = useRef(open);
  const previousOpenRef = useRef(open);
  openRef.current = open;
  reducedRef.current = reduced;

  const markOpen = () => {
    if (openRef.current) setPhase('open');
  };

  const markClosed = () => {
    if (!openRef.current) {
      measuredRef.current = 0;
      measured.value = 0;
      setPhase('closed');
    }
  };

  const animateTo = (toOpen: boolean) => {
    const finish = (finished?: boolean) => {
      'worklet';
      // 被新一轮开合打断时不收尾，交给最新一轮
      if (!finished) return;
      if (toOpen) scheduleOnRN(markOpen);
      else scheduleOnRN(markClosed);
    };
    if (reducedRef.current) {
      progress.value = withTiming(toOpen ? 1 : 0, timing.reduced, finish);
      return;
    }
    progress.value = withTiming(toOpen ? 1 : 0, toOpen ? timing.expand : timing.collapse, finish);
  };

  useEffect(() => {
    if (previousOpenRef.current === open) return;
    previousOpenRef.current = open;
    if (!open) {
      const wasStarted = openStartedRef.current;
      openStartedRef.current = false;
      if (!reduced && !wasStarted) {
        markClosed();
        return;
      }
      setPhase('closing');
      return;
    }
    setPhase('opening');
    if ((reduced || measuredRef.current > 0) && !openStartedRef.current) {
      openStartedRef.current = true;
      animateTo(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // 等 phase='closing' 同帧把外层切回高度裁切、内层切回绝对定位后再启动收起动画
  useEffect(() => {
    if (phase === 'closing' && !openRef.current) {
      animateTo(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  const isSettled = reduced || phase === 'open';

  const outer = useAnimatedStyle(() => {
    if (isSettled) {
      return { height: 'auto', overflow: 'visible' };
    }
    return {
      height: Math.max(0, measured.value * progress.value),
      overflow: 'hidden',
    };
  }, [isSettled]);

  const inner = useAnimatedStyle(
    () => ({
      opacity: reduced ? progress.value : Math.min(1, progress.value * 1.45),
      transform: reduced ? [] : [{ translateY: (1 - progress.value) * -SLIDE }],
    }),
    [reduced],
  );

  if (!open && phase === 'closed') return null;

  return (
    <Animated.View style={[style, outer]}>
      <Animated.View
        style={[contentStyle, inner, isSettled ? undefined : styles.measureOverlay]}
        onLayout={(e: LayoutChangeEvent) => {
          const height = e.nativeEvent.layout.height;
          if (height <= 0) return;
          measured.value = height;
          measuredRef.current = height;
          if (openRef.current && !openStartedRef.current && !reducedRef.current) {
            openStartedRef.current = true;
            setPhase('opening');
            animateTo(true);
          }
        }}
      >
        {children}
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  measureOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
});
