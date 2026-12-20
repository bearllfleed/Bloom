/**
 * 左滑出现「删除」：
 * - 同一时间仅允许一行保持左滑展开，左滑另一行或滚动列表时自动平滑右滑收起上一行；
 * - 直接基于真实位移 translation 驱动对称的展开/收起动画，无反向速度闪烁与断崖消失。
 */
import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import Swipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';

import { useTheme } from '@/ui/theme/ThemeProvider';

import { AppText } from './AppText';

const ACTION_WIDTH = 82;

let activeDeleteSwipeable: SwipeableMethods | null = null;

/** 关闭当前已左滑展开的删除行（列表滚动或切换视图时调用） */
export function closeActiveSwipeToDelete(): void {
  activeDeleteSwipeable?.close();
  activeDeleteSwipeable = null;
}

function DeleteAction({
  label,
  translation,
  onPress,
}: {
  label: string;
  translation: SharedValue<number>;
  onPress: () => void;
}) {
  const { colors, scheme } = useTheme();
  const animStyle = useAnimatedStyle(() => {
    const p = Math.max(0, Math.min(1, -translation.value / ACTION_WIDTH));
    const ease = p * p * (3 - 2 * p);
    return {
      opacity: p <= 0.005 ? 0 : 0.08 + ease * 0.92,
      transform: [{ translateX: (1 - ease) * 10 }, { scale: 0.9 + ease * 0.1 }],
    };
  });
  const fill = scheme === 'dark' ? '#C95448' : colors.danger;
  return (
    <Animated.View style={[styles.wrap, animStyle]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onPress}
        style={({ pressed }) => [styles.action, { backgroundColor: fill, opacity: pressed ? 0.8 : 1 }]}
      >
        <AppText variant="callout" color="#FFFAF0" style={styles.label}>
          {label}
        </AppText>
      </Pressable>
    </Animated.View>
  );
}

export function SwipeToDelete({
  children,
  label,
  onDelete,
}: {
  children: ReactNode;
  label: string;
  onDelete: () => void;
}) {
  const swipeRef = useRef<SwipeableMethods>(null);

  useEffect(
    () => () => {
      if (activeDeleteSwipeable && activeDeleteSwipeable === swipeRef.current) {
        activeDeleteSwipeable = null;
      }
    },
    [],
  );

  const renderRightActions = useCallback(
    (_progress: SharedValue<number>, translation: SharedValue<number>, methods: SwipeableMethods) => (
      <DeleteAction
        label={label}
        translation={translation}
        onPress={() => {
          methods.close();
          onDelete();
        }}
      />
    ),
    [label, onDelete],
  );

  return (
    <Swipeable
      ref={swipeRef}
      friction={1.15}
      rightThreshold={26}
      dragOffsetFromRight={-12}
      overshootRight={false}
      animationOptions={{ mass: 1, damping: 28, stiffness: 260, overshootClamping: true }}
      onSwipeableOpenStartDrag={() => {
        if (activeDeleteSwipeable && activeDeleteSwipeable !== swipeRef.current) {
          activeDeleteSwipeable.close();
        }
      }}
      onSwipeableWillOpen={() => {
        if (activeDeleteSwipeable && activeDeleteSwipeable !== swipeRef.current) {
          activeDeleteSwipeable.close();
        }
        activeDeleteSwipeable = swipeRef.current;
      }}
      onSwipeableClose={() => {
        if (activeDeleteSwipeable === swipeRef.current) {
          activeDeleteSwipeable = null;
        }
      }}
      renderRightActions={renderRightActions}
    >
      {children}
    </Swipeable>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingLeft: 8, justifyContent: 'center' },
  action: {
    flex: 1,
    minWidth: 74,
    paddingHorizontal: 14,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { fontWeight: '600' },
});
