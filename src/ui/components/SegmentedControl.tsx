/**
 * 分段控件：
 * - underline=true：复用双弹簧弹性下划线 UnderlineTabs，用于页面级视图切换；
 * - 默认胶囊分段：统一使用 LiquidGlassTabs（iOS 26+ 原生 SwiftUI 液态玻璃分段控件、
 *   Android 12+/13+ Kyant0/AndroidLiquidGlass 透镜滑块，低版本或减弱透明度自动降级为暖米凹槽 + 弹性浮块）；
 *   支持 surface="focus" 适配专注夜窗。
 */
import { LiquidGlassTabs } from './LiquidGlassTabs';
import { UnderlineTabs } from './UnderlineTabs';

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
}

export type SegmentedControlSurface = 'default' | 'focus';

export interface SegmentedControlProps<T extends string> {
  underline?: boolean;
  surface?: SegmentedControlSurface;
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
}

const HEIGHT = 40;
const PAD = 3;

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  underline = false,
  surface = 'default',
}: SegmentedControlProps<T>) {
  if (underline) {
    return <UnderlineTabs options={options} value={value} onChange={onChange} layout="equal" haptic deferChange />;
  }

  return (
    <LiquidGlassTabs
      options={options}
      value={value}
      onChange={onChange}
      height={HEIGHT}
      padding={PAD}
      surface={surface}
      deferChange
    />
  );
}
