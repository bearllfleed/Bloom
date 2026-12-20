/**
 * 手绘水彩手账组件套件（收拢精炼版）：
 * 与 Bloom 原生水粉绘本插画保持同一笔触语言，坚持「少边框、弱线色、重水彩质感」：
 * 1. 轻盈 HB 铅笔感暖棕灰细线（低透明度、微有机弧度），只用于核心容器与输入框，绝不处处画黑框；
 * 2. 任务日圆章保留轻微不规则的手绘轮廓，选中时使用纯色苔绿；
 * 3. 轻量拍立得相框（纯暖纸框 + 半透明手撕和纸胶带）与安静亚麻双弹簧分段槽。
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Line, Path } from 'react-native-svg';

import { haptics } from '@/platform/haptics';
import { AppText } from '@/ui/components/AppText';
import { RollingNumber } from '@/ui/components/RollingNumber';
import { Icon, type UiIconName } from '@/ui/icons/Icon';
import { springs, timing, useMotionReduced } from '@/ui/motion';
import { useTheme } from '@/ui/theme/ThemeProvider';

/** 确定性伪随机扰动（-1 ~ +1），笔触自然微异且不随重渲染抖动 */
function jitter(seed: number, step: number): number {
  const x = Math.sin(seed * 12.9898 + step * 78.233) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}

/** 柔和手绘铅笔圆角轮廓（克制微弧，不显锯齿杂乱） */
function sketchRectPath(w: number, h: number, r: number, seed = 0, amp = 0.65): string {
  const pad = 1.5;
  const x0 = pad;
  const y0 = pad;
  const x1 = Math.max(pad + 8, w - pad);
  const y1 = Math.max(pad + 8, h - pad);
  const cr = Math.min(r, (x1 - x0) / 2.2, (y1 - y0) / 2.2);
  const j = (k: number, scale = amp) => jitter(seed, k) * scale;

  const mx = (x0 + x1) / 2;
  const my = (y0 + y1) / 2;
  const sx = x0 + cr + j(1, amp * 0.4);
  const sy = y0 + j(2, amp * 0.5);

  return [
    `M ${sx.toFixed(1)} ${sy.toFixed(1)}`,
    `Q ${mx.toFixed(1)} ${(y0 + j(3, amp)).toFixed(1)} ${(x1 - cr + j(4, amp * 0.4)).toFixed(1)} ${(y0 + j(5, amp * 0.45)).toFixed(1)}`,
    `Q ${(x1 + j(6, amp * 0.4)).toFixed(1)} ${(y0 + j(7, amp * 0.4)).toFixed(1)} ${(x1 + j(8, amp * 0.45)).toFixed(1)} ${(y0 + cr + j(9, amp * 0.4)).toFixed(1)}`,
    `Q ${(x1 + j(10, amp * 0.8)).toFixed(1)} ${my.toFixed(1)} ${(x1 + j(11, amp * 0.45)).toFixed(1)} ${(y1 - cr + j(12, amp * 0.4)).toFixed(1)}`,
    `Q ${(x1 + j(13, amp * 0.4)).toFixed(1)} ${(y1 + j(14, amp * 0.4)).toFixed(1)} ${(x1 - cr + j(15, amp * 0.4)).toFixed(1)} ${(y1 + j(16, amp * 0.45)).toFixed(1)}`,
    `Q ${mx.toFixed(1)} ${(y1 + j(17, amp)).toFixed(1)} ${(x0 + cr + j(18, amp * 0.4)).toFixed(1)} ${(y1 + j(19, amp * 0.45)).toFixed(1)}`,
    `Q ${(x0 + j(20, amp * 0.4)).toFixed(1)} ${(y1 + j(21, amp * 0.4)).toFixed(1)} ${(x0 + j(22, amp * 0.45)).toFixed(1)} ${(y1 - cr + j(23, amp * 0.4)).toFixed(1)}`,
    `Q ${(x0 + j(24, amp * 0.8)).toFixed(1)} ${my.toFixed(1)} ${(x0 + j(25, amp * 0.45)).toFixed(1)} ${(y0 + cr + j(26, amp * 0.4)).toFixed(1)}`,
    `Q ${(x0 + j(27, amp * 0.4)).toFixed(1)} ${(y0 + j(28, amp * 0.4)).toFixed(1)} ${sx.toFixed(1)} ${sy.toFixed(1)}`,
    'Z',
  ].join(' ');
}

/** 轻柔手绘铅笔波浪线 */
function gentleWaveLinePath(w: number, y: number, seed = 1, amp = 1.45): string {
  const x0 = 2;
  const x1 = Math.max(10, w - 2);
  const span = x1 - x0;
  const segs = Math.max(4, Math.min(9, Math.round(span / 38)));
  const step = span / segs;
  let d = `M ${x0.toFixed(1)} ${(y + jitter(seed, 0) * amp * 0.25).toFixed(1)}`;
  for (let i = 0; i < segs; i++) {
    const dir = i % 2 === 0 ? -1 : 1;
    const cx = x0 + (i + 0.5) * step;
    const cy = y + dir * amp * (0.8 + Math.abs(jitter(seed, i + 1)) * 0.3);
    const ex = x0 + (i + 1) * step;
    const ey = y + jitter(seed, i + 10) * (amp * 0.24);
    d += ` Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`;
  }
  return d;
}

/** 柔和手绘有机圆形路径（任务日水彩圆章、行内图标底） */
function sketchCirclePath(cx: number, cy: number, r: number, seed = 0, amp = 0.5): string {
  const pts = 8;
  const coords: [number, number][] = [];
  for (let i = 0; i < pts; i++) {
    const a = (i / pts) * Math.PI * 2;
    const rr = r + jitter(seed, i) * amp;
    coords.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
  }
  const mid = (a: [number, number], b: [number, number]): [number, number] => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const start = mid(coords[pts - 1]!, coords[0]!);
  let d = `M ${start[0].toFixed(1)} ${start[1].toFixed(1)}`;
  for (let i = 0; i < pts; i++) {
    const cur = coords[i]!;
    const next = coords[(i + 1) % pts]!;
    const m = mid(cur, next);
    d += ` Q ${cur[0].toFixed(1)} ${cur[1].toFixed(1)} ${m[0].toFixed(1)} ${m[1].toFixed(1)}`;
  }
  return `${d} Z`;
}

/** 克制暖纸水彩手账色板（严守 纸白 / 暖沙 / 苔绿 / 橙花） */
export function useSketchPalette() {
  const { scheme } = useTheme();
  const dark = scheme === 'dark';
  return {
    dark,
    /** 柔和 HB 暖棕铅笔细线（不再抢戏） */
    ink: dark ? 'rgba(244, 228, 198, 0.24)' : 'rgba(116, 98, 78, 0.32)',
    /** 略深一点的焦点头卡/相框线 */
    inkMid: dark ? 'rgba(244, 228, 198, 0.38)' : 'rgba(104, 86, 68, 0.48)',
    /** 任务日圆章的轻柔收边线 */
    inkButton: dark ? 'rgba(255, 240, 212, 0.34)' : 'rgba(62, 50, 38, 0.42)',
    /** 极浅铅笔虚线与箭头 */
    inkSoft: dark ? 'rgba(244, 228, 198, 0.22)' : 'rgba(128, 108, 86, 0.24)',
    /** 标题波浪线柔和暖沙色 */
    waveSoft: dark ? 'rgba(244, 228, 198, 0.30)' : 'rgba(154, 136, 112, 0.46)',
    /** 极淡暖纸投影（仅用于拍立得） */
    paperShadow: dark ? 'rgba(0, 0, 0, 0.22)' : 'rgba(120, 100, 74, 0.07)',
    cardFill: dark ? '#1E353A' : '#FFFBF2',
    inputFill: dark ? '#1A3035' : '#F8F2E4',
    trackFill: dark ? '#162A2F' : '#EFE7D7',
    tabActiveFill: dark ? '#29454B' : '#FFFBF2',
    tabActiveBorder: dark ? 'rgba(244, 228, 198, 0.16)' : 'rgba(140, 118, 92, 0.16)',
    sageWash: dark ? 'rgba(136, 178, 132, 0.18)' : '#E8EFE0',
    /** 半透明手撕和纸胶带（无深色外描边） */
    tape: dark ? 'rgba(232, 198, 144, 0.36)' : 'rgba(224, 198, 158, 0.62)',
    /** 苔绿选中态 */
    mossMid: dark ? '#496B4E' : '#51694B',
  };
}

/** 轻柔手绘弯箭头 */
export function SketchChevron({ size = 15, color }: { size?: number; color?: string }) {
  const sketch = useSketchPalette();
  return (
    <Svg width={size} height={size} viewBox="0 0 18 18" fill="none">
      <Path
        d="M7 4.6 Q10 7.4 11.4 9 Q9.6 10.9 7 13.4"
        stroke={color ?? sketch.inkSoft}
        strokeWidth={1.45}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

/** 半透明手撕和纸胶带（无硬黑描边，轻贴在纸面上） */
export function WashiTape({
  width = 50,
  height = 14,
  angle = -2,
  style,
}: {
  width?: number;
  height?: number;
  angle?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const sketch = useSketchPalette();
  const w = width;
  const h = height;
  const tapePath = [
    `M 3 1.5 Q ${(w * 0.5).toFixed(1)} 0.8 ${(w - 3).toFixed(1)} 1.6`,
    `L ${(w - 1).toFixed(1)} ${(h * 0.32).toFixed(1)} L ${(w - 2.8).toFixed(1)} ${(h * 0.58).toFixed(1)} L ${(w - 1.2).toFixed(1)} ${(h * 0.85).toFixed(1)} L ${(w - 3.2).toFixed(1)} ${(h - 1.2).toFixed(1)}`,
    `Q ${(w * 0.5).toFixed(1)} ${(h - 0.6).toFixed(1)} 3.2 ${(h - 1.3).toFixed(1)}`,
    `L 1.2 ${(h * 0.78).toFixed(1)} L 2.8 ${(h * 0.52).toFixed(1)} L 1 ${(h * 0.25).toFixed(1)} Z`,
  ].join(' ');
  return (
    <View pointerEvents="none" style={[styles.tapeWrap, { transform: [{ rotate: `${angle}deg` }] }, style]}>
      <Svg width={w} height={h}>
        <Path d={tapePath} fill={sketch.tape} />
      </Svg>
    </View>
  );
}

export interface SketchBoxProps {
  children: ReactNode;
  radius?: number;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  /** 极淡暖纸投影（默认关闭，保持页面贴纸自然） */
  paperShadow?: boolean;
  seed?: number;
  style?: StyleProp<ViewStyle>;
}

/** 轻柔手绘暖纸容器（HB 暖灰细铅笔框，不压迫视觉） */
export function SketchBox({
  children,
  radius = 16,
  fill,
  stroke,
  strokeWidth = 1.15,
  paperShadow = false,
  seed = 0,
  style,
}: SketchBoxProps) {
  const sketch = useSketchPalette();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const handleLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (Math.abs(width - size.width) > 0.5 || Math.abs(height - size.height) > 0.5) {
      setSize({ width, height });
    }
  };

  const resolvedFill = fill ?? sketch.cardFill;
  const resolvedStroke = stroke ?? sketch.ink;
  const mainPath = size.width > 0 && size.height > 0 ? sketchRectPath(size.width, size.height, radius, seed, 0.65) : '';

  return (
    <View onLayout={handleLayout} style={[styles.boxWrap, style]}>
      {mainPath ? (
        <Svg pointerEvents="none" width={size.width + 3} height={size.height + 4} style={styles.boxSvg}>
          {paperShadow ? <Path d={mainPath} fill={sketch.paperShadow} transform="translate(1.2, 2)" /> : null}
          <Path d={mainPath} fill={resolvedFill} />
          <Path
            d={mainPath}
            fill="none"
            stroke={resolvedStroke}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      ) : null}
      {children}
    </View>
  );
}

/** 手绘铅笔细框输入框（浅象牙纸底 + 柔和铅笔框，聚焦转苔绿） */
export function SketchInputBox({
  children,
  focused = false,
  disabled = false,
  seed = 21,
  style,
}: {
  children: ReactNode;
  focused?: boolean;
  disabled?: boolean;
  seed?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  const sketch = useSketchPalette();
  return (
    <SketchBox
      radius={12}
      seed={seed}
      fill={sketch.inputFill}
      stroke={focused ? colors.primary : sketch.ink}
      strokeWidth={focused ? 1.4 : 1.1}
      style={[styles.inputBox, disabled && styles.inputDisabled, style]}
    >
      {children}
    </SketchBox>
  );
}

/** 轻柔手绘波浪下划线 / 极淡铅笔虚线 */
export function SketchUnderline({
  color,
  strokeWidth = 1.4,
  dashed = false,
  seed = 1,
  wave = 1.45,
  style,
}: {
  color?: string;
  strokeWidth?: number;
  dashed?: boolean;
  seed?: number;
  wave?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const sketch = useSketchPalette();
  const [width, setWidth] = useState(0);
  const stroke = color ?? (dashed ? sketch.inkSoft : sketch.waveSoft);

  return (
    <View
      pointerEvents="none"
      onLayout={(e) => {
        const next = e.nativeEvent.layout.width;
        if (Math.abs(next - width) > 0.5) setWidth(next);
      }}
      style={[styles.lineHost, style]}
    >
      {width > 0 ? (
        <Svg width={width} height={8}>
          {dashed ? (
            <Line
              x1={2}
              y1={4}
              x2={Math.max(8, width - 2)}
              y2={4}
              stroke={stroke}
              strokeWidth={strokeWidth}
              strokeLinecap="round"
              strokeDasharray="4 4"
            />
          ) : (
            <Path
              d={gentleWaveLinePath(width, 4, seed, wave)}
              fill="none"
              stroke={stroke}
              strokeWidth={strokeWidth}
              strokeLinecap="round"
            />
          )}
        </Svg>
      ) : null}
    </View>
  );
}

// 所有旧表单的提交按钮与新建项目共用相同的纯色按钮及按压、加载状态。
export { CandyButton as SketchButton } from '@/ui/components/CandyButton';

export interface SketchTabOption<T extends string> {
  value: T;
  label: string;
  disabled?: boolean;
}

/** 安静无框亚麻分段槽（柔和纸底 + 双弹簧暖白纸片滑块） */
export function SketchTabs<T extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly SketchTabOption<T>[];
  value: T;
  onChange: (next: T) => void;
}) {
  const { colors } = useTheme();
  const sketch = useSketchPalette();
  const reduced = useMotionReduced();
  const [width, setWidth] = useState(0);
  const [visual, setVisual] = useState<T>(value);
  const lastIndexRef = useRef<number | null>(null);
  const lastSegRef = useRef(0);

  useEffect(() => {
    setVisual(value);
  }, [value]);

  const pad = 4;
  const height = 42;
  const index = Math.max(
    0,
    options.findIndex((o) => o.value === visual),
  );
  const seg = width > 0 ? (width - pad * 2) / Math.max(1, options.length) : 0;
  const startX = useSharedValue(0);
  const endX = useSharedValue(0);

  const moveThumb = (nextIdx: number, prevIdx: number | null, segW: number, animate: boolean) => {
    const nextStart = nextIdx * segW;
    const nextEnd = nextStart + segW;
    cancelAnimation(startX);
    cancelAnimation(endX);
    if (!animate || prevIdx === null || prevIdx === nextIdx) {
      startX.value = nextStart;
      endX.value = nextEnd;
      return;
    }
    if (reduced) {
      startX.value = withTiming(nextStart, timing.reduced);
      endX.value = withTiming(nextEnd, timing.reduced);
      return;
    }
    if (nextIdx > prevIdx) {
      endX.value = withSpring(nextEnd, springs.elasticLead);
      startX.value = withSpring(nextStart, springs.elasticTrail);
    } else {
      startX.value = withSpring(nextStart, springs.elasticLead);
      endX.value = withSpring(nextEnd, springs.elasticTrail);
    }
  };

  useEffect(() => {
    if (seg <= 0) return;
    const widthChanged = Math.abs(lastSegRef.current - seg) > 0.5;
    const prevIdx = lastIndexRef.current;
    lastSegRef.current = seg;
    lastIndexRef.current = index;
    if (prevIdx === null || widthChanged) {
      moveThumb(index, null, seg, false);
      return;
    }
    if (prevIdx === index) return;
    moveThumb(index, prevIdx, seg, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, reduced, seg]);

  const thumbStyle = useAnimatedStyle(() => {
    const left = Math.min(startX.value, endX.value);
    const thumbW = Math.max(0, Math.abs(endX.value - startX.value));
    return {
      transform: [{ translateX: left }],
      width: thumbW,
    };
  });

  const thumbH = height - pad * 2;

  return (
    <View
      accessibilityRole="tablist"
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={[styles.tabsRoot, { height, padding: pad, backgroundColor: sketch.trackFill }]}
    >
      {seg > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.tabsThumb,
            {
              top: pad,
              left: pad,
              height: thumbH,
              backgroundColor: sketch.tabActiveFill,
              borderColor: sketch.tabActiveBorder,
            },
            thumbStyle,
          ]}
        />
      ) : null}

      {options.map((option, optIdx) => {
        const selected = option.value === visual;
        const disabled = Boolean(option.disabled);
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityState={{ selected, disabled }}
            disabled={disabled}
            onPress={() => {
              if (disabled || (option.value === value && option.value === visual)) return;
              haptics.selection();
              const prevIdx = lastIndexRef.current ?? index;
              setVisual(option.value);
              if (seg > 0) {
                lastIndexRef.current = optIdx;
                moveThumb(optIdx, prevIdx, seg, true);
              }
              onChange(option.value);
            }}
            style={[styles.tabItem, disabled && !selected && styles.tabDisabled]}
          >
            <AppText
              variant="callout"
              color={selected ? colors.emphasis : colors.textSecondary}
              style={selected ? styles.tabLabelActive : undefined}
            >
              {option.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

/** 精简拍立得小画框（纯暖纸外框 + 半透明和纸胶带 + 轻巧铅笔角标，把画面还给水粉物件） */
export function SketchIconFrame({
  children,
  onPress,
  accessibilityLabel,
}: {
  children: ReactNode;
  onPress: () => void;
  accessibilityLabel: string;
}) {
  const { colors } = useTheme();
  const sketch = useSketchPalette();
  const reduced = useMotionReduced();
  const scale = useSharedValue(1);
  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }, { rotate: '-1.5deg' }],
  }));

  const w = 80;
  const h = 84;
  const outerPath = sketchRectPath(w, h, 10, 9, 0.65);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      onPressIn={() => {
        if (!reduced) scale.value = withTiming(0.94, timing.press);
      }}
      onPressOut={() => {
        if (!reduced) scale.value = withSpring(1, springs.gentle);
      }}
    >
      <Animated.View style={[styles.iconFrame, animStyle]}>
        <WashiTape width={40} height={13} angle={2} style={styles.frameTape} />
        <Svg pointerEvents="none" width={w + 4} height={h + 4} style={styles.boxSvg}>
          <Path d={outerPath} fill={sketch.paperShadow} transform="translate(1.4, 2.2)" />
          <Path
            d={outerPath}
            fill={sketch.cardFill}
            stroke={sketch.inkMid}
            strokeWidth={1.15}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
        <View style={styles.iconWell}>{children}</View>
        <View style={[styles.swapBadge, { backgroundColor: sketch.cardFill, borderColor: sketch.inkMid }]}>
          <Icon name="edit" size={11} color={colors.textSecondary} />
        </View>
      </Animated.View>
    </Pressable>
  );
}

/** 手账设置行（无框嫩绿水彩小圆底 + 极淡铅笔虚线 + 轻柔弯箭头） */
export function SketchRow({
  icon,
  label,
  value,
  valueTone = 'primary',
  right,
  hint,
  hintTone = 'secondary',
  onHintPress,
  onPress,
  disabled = false,
  showDivider = false,
  seed = 1,
}: {
  icon?: UiIconName;
  label: string;
  value?: string;
  valueTone?: 'primary' | 'secondary' | 'warning' | 'link' | 'success';
  right?: ReactNode;
  hint?: string;
  hintTone?: 'secondary' | 'warning';
  onHintPress?: () => void;
  onPress?: () => void;
  disabled?: boolean;
  showDivider?: boolean;
  seed?: number;
}) {
  const { colors } = useTheme();
  const sketch = useSketchPalette();
  const valueColor =
    valueTone === 'warning'
      ? colors.warning
      : valueTone === 'success'
        ? colors.success
        : valueTone === 'link'
          ? colors.link
          : valueTone === 'secondary'
            ? colors.textSecondary
            : colors.text;

  return (
    <View>
      {showDivider ? <SketchUnderline dashed seed={seed} strokeWidth={1} style={styles.rowDivider} /> : null}
      <Pressable
        accessibilityRole={onPress ? 'button' : undefined}
        accessibilityState={onPress ? { disabled } : undefined}
        disabled={disabled || !onPress}
        onPress={onPress}
        style={({ pressed }) => [
          styles.rowPress,
          disabled && styles.rowDisabled,
          pressed && onPress && styles.rowPressed,
        ]}
      >
        {icon ? (
          <View style={styles.rowIconWrap}>
            <Svg pointerEvents="none" width={30} height={30} style={styles.rowIconSvg}>
              <Path d={sketchCirclePath(15, 15, 13.5, seed, 0.5)} fill={sketch.sageWash} />
            </Svg>
            <Icon name={icon} size={14} color={colors.primary} />
          </View>
        ) : null}
        <View style={styles.rowBody}>
          <View style={styles.rowMain}>
            <AppText variant="body" color={colors.text} style={styles.rowLabel}>
              {label}
            </AppText>
            {value ? (
              <AppText variant="callout" color={valueColor} numberOfLines={1} style={styles.rowValue}>
                {value}
              </AppText>
            ) : null}
            {right ?? (onPress && !disabled ? <SketchChevron size={15} color={sketch.inkSoft} /> : null)}
          </View>
          {hint ? (
            onHintPress ? (
              <Pressable onPress={onHintPress} hitSlop={6}>
                <AppText variant="caption" tone={hintTone}>
                  {hint}
                </AppText>
              </Pressable>
            ) : (
              <AppText variant="caption" tone={hintTone}>
                {hint}
              </AppText>
            )
          ) : null}
        </View>
      </Pressable>
    </View>
  );
}

/** 苔绿任务日圆章 */
export function SketchDayCircle({
  label,
  active,
  seed = 1,
  accessibilityLabel,
  onPress,
}: {
  label: string;
  active: boolean;
  seed?: number;
  accessibilityLabel: string;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const sketch = useSketchPalette();
  const d = 38;
  const circlePath = sketchCirclePath(d / 2, d / 2, 16.5, seed, 0.5);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ pressed }) => [styles.dayCircle, pressed && styles.rowPressed]}
    >
      <Svg pointerEvents="none" width={d} height={d} style={styles.daySvg}>
        <Path
          d={circlePath}
          fill={active ? colors.primary : sketch.cardFill}
          stroke={active ? 'none' : sketch.inkSoft}
          strokeWidth={1.1}
        />
      </Svg>
      <AppText variant="callout" color={active ? colors.onPrimary : colors.textSecondary} style={styles.dayLabel}>
        {label}
      </AppText>
    </Pressable>
  );
}

/** 无框手账小胶囊（快速单位、时长预设、开始日期、坚持周期） */
export function SketchChip({
  label,
  active = false,
  size = 'sm',
  disabled = false,
  onPress,
  onDisabledPress,
  accessibilityLabel,
}: {
  label: string;
  active?: boolean;
  size?: 'sm' | 'md';
  disabled?: boolean;
  onPress: () => void;
  onDisabledPress?: () => void;
  accessibilityLabel?: string;
}) {
  const { colors } = useTheme();
  const sketch = useSketchPalette();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected: active, disabled }}
      onPress={() => {
        if (disabled) {
          onDisabledPress?.();
          return;
        }
        onPress();
      }}
      style={({ pressed }) => [
        size === 'md' ? styles.chipMd : styles.chip,
        {
          backgroundColor: active ? sketch.mossMid : sketch.trackFill,
          opacity: disabled ? 0.42 : 1,
        },
        pressed && !disabled && styles.rowPressed,
      ]}
    >
      <AppText
        variant={size === 'md' ? 'callout' : 'micro'}
        color={active ? colors.onPrimary : colors.textSecondary}
        style={active && styles.chipBold}
      >
        {label}
      </AppText>
    </Pressable>
  );
}

/** 手绘单选圆圈行（用于打卡频率等单选列表） */
export function SketchRadio({
  selected,
  label,
  seed = 1,
  onPress,
  right,
}: {
  selected: boolean;
  label: string;
  seed?: number;
  onPress: () => void;
  right?: ReactNode;
}) {
  const { colors } = useTheme();
  const sketch = useSketchPalette();
  const d = 22;
  const ringPath = sketchCirclePath(d / 2, d / 2, 9, seed, 0.4);
  const dotPath = sketchCirclePath(d / 2, d / 2, 4.8, seed + 5, 0.35);

  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      onPress={() => {
        haptics.selection();
        onPress();
      }}
      style={styles.radioRow}
    >
      <Svg pointerEvents="none" width={d} height={d}>
        <Path
          d={ringPath}
          fill={selected ? sketch.sageWash : sketch.cardFill}
          stroke={selected ? colors.primary : sketch.inkMid}
          strokeWidth={selected ? 1.5 : 1.15}
          strokeLinecap="round"
        />
        {selected ? <Path d={dotPath} fill={sketch.mossMid} /> : null}
      </Svg>
      <AppText variant="body" color={colors.text} style={[styles.radioLabel, selected && styles.chipBold]}>
        {label}
      </AppText>
      {right}
    </Pressable>
  );
}

/** 手绘圆钮步进器（暖亚麻手绘圆钮 + 滚动数字 + 长按连发 + 边界轻摇） */
export function SketchStepper({
  value,
  min,
  max,
  onChange,
  unit = '',
  accessibilityLabel,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  unit?: string;
  accessibilityLabel: string;
}) {
  const { colors } = useTheme();
  const sketch = useSketchPalette();
  const shake = useSharedValue(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(value);
  latest.current = value;

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const bump = () => {
    shake.value = withSequence(
      withTiming(-4, { duration: 50 }),
      withTiming(4, { duration: 50 }),
      withTiming(0, { duration: 50 }),
    );
  };

  const step = (delta: number, isRepeat = false): boolean => {
    const next = latest.current + delta;
    if (next < min || next > max) {
      bump();
      return false;
    }
    if (!isRepeat) haptics.selection();
    latest.current = next;
    onChange(next);
    return true;
  };

  const startRepeat = (delta: number, interval = 260) => {
    timer.current = setTimeout(() => {
      if (step(delta, true)) startRepeat(delta, Math.max(60, interval * 0.8));
    }, interval);
  };
  const stopRepeat = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };

  const shakeStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shake.value }] }));
  const d = 34;

  const renderBtn = (delta: number) => {
    const disabled = delta < 0 ? value <= min : value >= max;
    const circlePath = sketchCirclePath(d / 2, d / 2, 15, delta < 0 ? 71 : 73, 0.45);
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={delta < 0 ? '减少' : '增加'}
        hitSlop={4}
        onPress={() => step(delta)}
        onLongPress={() => startRepeat(delta)}
        delayLongPress={400}
        onPressOut={stopRepeat}
        style={({ pressed }) => [
          styles.stepperBtn,
          { opacity: disabled ? 0.38 : 1 },
          pressed && !disabled && styles.rowPressed,
        ]}
      >
        <Svg pointerEvents="none" width={d} height={d} style={styles.daySvg}>
          <Path d={circlePath} fill={sketch.trackFill} stroke={sketch.ink} strokeWidth={1.05} strokeLinecap="round" />
        </Svg>
        <Icon name={delta < 0 ? 'minus' : 'plus'} size={15} color={colors.text} />
      </Pressable>
    );
  };

  return (
    <View
      style={styles.stepperRoot}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ text: `${value}${unit}` }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => step(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
    >
      {renderBtn(-1)}
      <Animated.View style={[styles.stepperValue, shakeStyle]}>
        <RollingNumber value={value} variant="numberM" />
      </Animated.View>
      {renderBtn(1)}
    </View>
  );
}

const styles = StyleSheet.create({
  boxWrap: {
    position: 'relative',
  },
  boxSvg: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  inputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 46,
    paddingHorizontal: 14,
    gap: 8,
  },
  inputDisabled: {
    opacity: 0.6,
  },
  lineHost: {
    height: 8,
    alignSelf: 'stretch',
    justifyContent: 'center',
  },
  tapeWrap: {
    alignSelf: 'center',
    zIndex: 3,
  },
  tabsRoot: {
    flexDirection: 'row',
    position: 'relative',
    borderRadius: 13,
  },
  tabsThumb: {
    position: 'absolute',
    borderRadius: 10,
    borderWidth: 1,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabDisabled: {
    opacity: 0.45,
  },
  tabLabelActive: {
    fontWeight: '600',
  },
  iconFrame: {
    width: 80,
    height: 84,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  iconWell: {
    width: 64,
    height: 64,
    alignItems: 'center',
    justifyContent: 'center',
  },
  frameTape: {
    position: 'absolute',
    top: -6,
  },
  swapBadge: {
    position: 'absolute',
    right: -3,
    bottom: -3,
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowDivider: {
    marginHorizontal: 14,
  },
  rowPress: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 52,
  },
  rowDisabled: {
    opacity: 0.5,
  },
  rowPressed: {
    opacity: 0.72,
  },
  rowIconWrap: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  rowIconSvg: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  rowBody: {
    flex: 1,
    gap: 3,
  },
  rowMain: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rowLabel: {
    flex: 1,
  },
  rowValue: {
    fontWeight: '500',
    maxWidth: '52%',
  },
  dayCircle: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  daySvg: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  dayLabel: {
    fontWeight: '600',
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 11,
  },
  chipMd: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 14,
  },
  chipBold: {
    fontWeight: '600',
  },
  radioRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 40,
  },
  radioLabel: {
    flex: 1,
  },
  stepperRoot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepperBtn: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  stepperValue: {
    minWidth: 28,
    alignItems: 'center',
  },
});
