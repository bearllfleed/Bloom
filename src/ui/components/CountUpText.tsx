/**
 * 数字滚入（y-motion count-up）：数值第一次出现时从 0 缓出到目标，之后数值变化时从当前值短促过渡。
 * - 只用于「结果型」数字（回顾汇总、年报、毕业证书、相伴天数），打卡数值继续用 RollingNumber；
 * - 带 playKey 时同一次运行内只播第一次，切回页面直接显示终值；
 * - 减弱动态时直接显示终值；读屏读到的永远是终值。
 */
import { useEffect, useRef, useState } from 'react';

import { monotonicNow } from '@/platform/monotonicNow';
import { useMotionReduced } from '@/ui/motion';
import { hasPlayed, markPlayed } from '@/ui/motion/playOnce';

import { AppText, type AppTextProps } from './AppText';

export interface CountUpTextProps extends Omit<AppTextProps, 'children'> {
  value: number;
  /** 把当前显示的整数格式化成文案，默认原样输出 */
  format?: (n: number) => string;
  durationMs?: number;
  /** 首次入场前的等待（让位于外层入场动画） */
  delayMs?: number;
  playKey?: string;
}

export function easeOutExpo(t: number): number {
  return t >= 1 ? 1 : 1 - Math.pow(2, -10 * t);
}

/** 当前帧应显示的整数：t 为 0~1 的进度 */
export function countUpFrame(from: number, to: number, t: number): number {
  if (t >= 1) return to;
  return Math.round(from + (to - from) * easeOutExpo(Math.max(0, t)));
}

const identity = (n: number) => String(n);

export function CountUpText({
  value,
  format = identity,
  durationMs = 900,
  delayMs = 0,
  playKey,
  ...textProps
}: CountUpTextProps) {
  const reduced = useMotionReduced();
  const target = Math.max(0, Math.round(value));
  const [display, setDisplay] = useState(() => (reduced || hasPlayed(playKey) ? target : 0));
  const shownRef = useRef(display);
  const startedRef = useRef(false);

  useEffect(() => {
    if (reduced) return;
    const from = shownRef.current;
    if (from === target) {
      markPlayed(playKey);
      return;
    }
    const first = !startedRef.current;
    startedRef.current = true;
    const total = first ? durationMs : Math.round(durationMs * 0.55);
    let frame = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let startedAt = 0;

    const tick = () => {
      const t = (monotonicNow() - startedAt) / total;
      const next = countUpFrame(from, target, t);
      if (next !== shownRef.current) {
        shownRef.current = next;
        setDisplay(next);
      }
      if (t < 1) frame = requestAnimationFrame(tick);
      else markPlayed(playKey);
    };
    const start = () => {
      startedAt = monotonicNow();
      frame = requestAnimationFrame(tick);
    };

    if (first && delayMs > 0) timer = setTimeout(start, delayMs);
    else start();
    return () => {
      if (timer) clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
  }, [delayMs, durationMs, playKey, reduced, target]);

  const shown = reduced ? target : display;
  return (
    <AppText {...textProps} accessibilityLabel={format(target)}>
      {format(shown)}
    </AppText>
  );
}
