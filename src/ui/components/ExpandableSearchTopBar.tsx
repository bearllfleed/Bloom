/**
 * 搜索图标原位展开顶栏（方案 5）：
 * - 常规态右侧展示无底色搜索图标，完全不占用纸面留白；
 * - 点击后由搜索图标平滑横向伸展为完整圆角胶囊输入框并自动聚焦，标题与返回渐隐退让；
 * - 点「取消」或系统返回键清空并收回为原位搜索图标，遵守系统减弱动态设置。
 */
import { useCallback, useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import {
  BackHandler,
  Keyboard,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
} from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { feedback } from '@/platform/feedback';
import { translate } from '@/i18n/core';
import { AppText } from '@/ui/components/AppText';
import { RoundIconButton } from '@/ui/components/TopBar';
import { springs, timing, useMotionReduced } from '@/ui/motion';
import { useTheme } from '@/ui/theme/ThemeProvider';
import { inset } from '@/ui/tokens';
import { JournalIcon } from '@/ui/windowJournal/NavIcons';

const CIRCLE_SIZE = 40;
const CANCEL_WIDTH = 48;
const CANCEL_GAP = 6;
const EXTRA_RIGHT_SLOT = 48;

export interface ExpandableSearchTopBarProps {
  title: string;
  onBack: () => void;
  query: string;
  onChangeQuery: (next: string) => void;
  placeholder?: string;
  /** 折叠态下位于搜索钮右侧的附加按钮（如写心情） */
  rightExtra?: ReactNode;
  scrolled?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
}

export function ExpandableSearchTopBar({
  title,
  onBack,
  query,
  onChangeQuery,
  placeholder,
  rightExtra,
  scrolled = false,
  onExpandedChange,
}: ExpandableSearchTopBarProps) {
  const effectivePlaceholder = placeholder ?? translate('a11y.search', { ns: 'common' });
  const insets = useSafeAreaInsets();
  const { width: screenWidth } = useWindowDimensions();
  const { colors } = useTheme();
  const reduced = useMotionReduced();
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const focusFrameRef = useRef<number | null>(null);

  const [expanded, setExpanded] = useState(false);
  const [barWidth, setBarWidth] = useState(0);
  const progress = useSharedValue(0);

  const resolvedBarWidth = Math.max(200, barWidth > 0 ? barWidth : screenWidth - inset.page * 2);
  const collapsedRight = rightExtra ? EXTRA_RIGHT_SLOT : 0;
  const expandedRight = CANCEL_WIDTH + CANCEL_GAP;
  const expandedWidth = Math.max(120, resolvedBarWidth - expandedRight);

  const setSearchOpen = useCallback(
    (next: boolean) => {
      setExpanded(next);
      onExpandedChange?.(next);
      if (reduced) {
        progress.value = withTiming(next ? 1 : 0, timing.reduced);
      } else {
        progress.value = withSpring(next ? 1 : 0, springs.press);
      }
      if (focusFrameRef.current !== null) {
        cancelAnimationFrame(focusFrameRef.current);
        focusFrameRef.current = null;
      }
      if (next) {
        focusFrameRef.current = requestAnimationFrame(() => {
          focusFrameRef.current = null;
          inputRef.current?.focus?.();
        });
      } else {
        Keyboard.dismiss();
      }
    },
    [onExpandedChange, progress, reduced],
  );

  const handleOpen = useCallback(() => {
    feedback.select();
    setSearchOpen(true);
  }, [setSearchOpen]);

  const handleClose = useCallback(() => {
    onChangeQuery('');
    setSearchOpen(false);
  }, [onChangeQuery, setSearchOpen]);

  useEffect(() => {
    return () => {
      if (focusFrameRef.current !== null) {
        cancelAnimationFrame(focusFrameRef.current);
        focusFrameRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!expanded) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      handleClose();
      return true;
    });
    return () => sub.remove();
  }, [expanded, handleClose]);

  const chromeStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.45], [1, 0], Extrapolation.CLAMP),
    transform: [{ translateX: reduced ? 0 : interpolate(progress.value, [0, 0.5], [0, -8], Extrapolation.CLAMP) }],
  }));

  const pillContainerStyle = useAnimatedStyle(() => ({
    width: interpolate(progress.value, [0, 1], [CIRCLE_SIZE, expandedWidth], Extrapolation.CLAMP),
    right: interpolate(progress.value, [0, 1], [collapsedRight, expandedRight], Extrapolation.CLAMP),
  }));

  const inputOpacityStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0.35, 1], [0, 1], Extrapolation.CLAMP),
  }));

  const cancelStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0.35, 1], [0, 1], Extrapolation.CLAMP),
    transform: [{ translateX: reduced ? 0 : interpolate(progress.value, [0.35, 1], [10, 0], Extrapolation.CLAMP) }],
  }));

  return (
    <View
      style={[
        styles.root,
        {
          paddingTop: insets.top,
          borderBottomColor: scrolled || expanded ? colors.hairline : 'transparent',
        },
      ]}
    >
      <View
        style={styles.bar}
        onLayout={(event: LayoutChangeEvent) => {
          const inner = Math.max(0, event.nativeEvent.layout.width - inset.page * 2);
          if (inner > 0 && inner !== barWidth) setBarWidth(inner);
        }}
      >
        <View style={styles.barInner}>
          {/* 常规顶栏元素（展开搜索时淡出退让） */}
          <Animated.View pointerEvents={expanded ? 'none' : 'auto'} style={[styles.normalRow, chromeStyle]}>
            <View style={styles.side}>
              <RoundIconButton icon="back" onPress={onBack} label={translate('a11y.back', { ns: 'common' })} />
            </View>
            <AppText variant="title2" numberOfLines={1} style={styles.title} accessibilityRole="header">
              {title}
            </AppText>
            <View style={[styles.side, styles.right]}>
              {/* 为右侧搜索图标预留位置 */}
              <View style={styles.searchSpacer} />
              {rightExtra}
            </View>
          </Animated.View>

          {/* 搜索图标原位展开为实底输入框 */}
          <Animated.View style={[styles.morphAnchor, pillContainerStyle]}>
            <View style={[styles.searchField, expanded && { backgroundColor: colors.sunken }]}>
              {!expanded ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={effectivePlaceholder}
                  onPress={handleOpen}
                  hitSlop={4}
                  style={({ pressed }) => [styles.iconTrigger, pressed && styles.pressed]}
                >
                  <JournalIcon name="search" size={19} color={colors.text} />
                </Pressable>
              ) : (
                <View style={[styles.inputRow, { width: expandedWidth }]}>
                  <View style={styles.searchIconLead}>
                    <JournalIcon name="search" size={17} color={colors.textSecondary} />
                  </View>
                  <Animated.View style={[styles.inputFlex, inputOpacityStyle]}>
                    <TextInput
                      ref={inputRef}
                      value={query}
                      onChangeText={onChangeQuery}
                      placeholder={effectivePlaceholder}
                      placeholderTextColor={colors.textMuted}
                      returnKeyType="search"
                      autoCorrect={false}
                      numberOfLines={1}
                      accessibilityLabel={effectivePlaceholder}
                      style={[styles.input, { color: colors.text }]}
                    />
                  </Animated.View>
                  {query.length > 0 ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={translate('a11y.clearSearch', { ns: 'common' })}
                      onPress={() => onChangeQuery('')}
                      hitSlop={6}
                      style={({ pressed }) => [styles.clearBtn, pressed && styles.pressed]}
                    >
                      <JournalIcon name="close" size={14} color={colors.textSecondary} />
                    </Pressable>
                  ) : null}
                </View>
              )}
            </View>
          </Animated.View>

          {/* 展开态右侧取消按钮 */}
          <Animated.View pointerEvents={expanded ? 'auto' : 'none'} style={[styles.cancelWrap, cancelStyle]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={translate('a11y.cancelSearch', { ns: 'common' })}
              onPress={handleClose}
              hitSlop={6}
              style={({ pressed }) => [styles.cancelBtn, pressed && styles.pressed]}
            >
              <AppText variant="callout" tone="link" numberOfLines={1}>
                {translate('actions.cancel', { ns: 'common' })}
              </AppText>
            </Pressable>
          </Animated.View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  bar: {
    height: 56,
    paddingHorizontal: inset.page,
    justifyContent: 'center',
  },
  barInner: {
    height: 44,
    justifyContent: 'center',
    position: 'relative',
  },
  normalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 44,
  },
  side: {
    width: 98,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  right: {
    justifyContent: 'flex-end',
  },
  searchSpacer: {
    width: 44,
    height: 44,
  },
  title: {
    flex: 1,
    textAlign: 'center',
  },
  morphAnchor: {
    position: 'absolute',
    top: 2,
    height: CIRCLE_SIZE,
    zIndex: 2,
  },
  searchField: {
    borderRadius: CIRCLE_SIZE / 2,
    overflow: 'hidden',
    flex: 1,
    height: CIRCLE_SIZE,
    justifyContent: 'center',
  },
  iconTrigger: {
    width: CIRCLE_SIZE,
    height: CIRCLE_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    height: CIRCLE_SIZE,
    paddingLeft: 12,
    paddingRight: 6,
    gap: 6,
  },
  searchIconLead: {
    width: 18,
    height: CIRCLE_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inputFlex: {
    flex: 1,
    height: CIRCLE_SIZE,
    justifyContent: 'center',
  },
  input: {
    fontSize: 15,
    height: CIRCLE_SIZE,
    paddingVertical: 0,
    paddingHorizontal: 0,
    margin: 0,
    textAlignVertical: 'center',
    includeFontPadding: false,
  },
  clearBtn: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelWrap: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    width: CANCEL_WIDTH,
    justifyContent: 'center',
    alignItems: 'flex-end',
  },
  cancelBtn: {
    minHeight: 40,
    minWidth: 40,
    justifyContent: 'center',
    alignItems: 'flex-end',
  },
  pressed: {
    opacity: 0.72,
  },
});
