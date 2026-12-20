/**
 * 窗边日记手绘线性图标（与 docs/window-journal/daily.jpg / glass.jpg 一致）：
 * 导航栏四个图标在选中态呈现暖杏底填充（#FBE0BD）+ 暖柿色描边（#AC471C）。
 */
import { memo } from 'react';
import Svg, { Path } from 'react-native-svg';

export type JournalIconName =
  | 'today'
  | 'nest'
  | 'review'
  | 'album'
  | 'plus'
  | 'me'
  | 'right'
  | 'play'
  | 'close'
  | 'down'
  | 'mail'
  | 'more'
  | 'check'
  | 'paw'
  | 'search'
  | 'expand'
  | 'collapse';

const PATHS: Record<JournalIconName, string> = {
  today: 'M4 5 Q4 4 6 4 H18 Q20 4 20 6 V19 Q20 21 18 21 H6 Q4 21 4 19 Z M8 2 V6 M16 2 V6 M4 9 H20 M9 15 L11 17 15 13',
  nest: 'M3 12 L2 4 Q2 2 8 7 Q12 6 16 7 Q22 2 22 4 L21 12 Q24 21 12 21 Q0 21 3 12 Z M8 13 V14 M16 13 V14 M11 16 Q12 18 13 16',
  review: 'M3 19 L3 6 Q6 4 12 7 Q18 4 21 6 V19 Q17 17 12 20 Q7 17 3 19 Z M12 7 V20 M6 10 L9 11 M6 13 L9 14',
  album: 'M5 4 L19 2 L21 19 L7 21 Z M3 8 L2 22 L14 22 M10 10 L12 13 L16 8',
  plus: 'M12 4 V20 M4 12 H20',
  me: 'M16 7 A4 4 0 1 1 8 7 A4 4 0 1 1 16 7 M4 21 Q4 14 12 14 Q20 14 20 21 Z',
  right: 'M9 6 L15 12 L9 18',
  play: 'M7 4 L19 12 L7 20 Z',
  close: 'M5 5 L19 19 M5 19 L19 5',
  down: 'M5 9 L12 16 L19 9',
  mail: 'M3 5 H21 V19 H3 Z M3 6 L12 13 L21 6',
  more: 'M4 12 H5 M11 12 H12 M18 12 H19',
  check: 'M4 13 L9 18 L20 6',
  paw: 'M6 17 C6 15 9 11 12 11 C15 11 18 15 18 17 Q18 21 12 19 Q6 21 6 17 Z M4 9 v2 M9 5 v2 M15 5 v2 M20 9 v2',
  search: 'M16.5 10.5 A6 6 0 1 1 4.5 10.5 A6 6 0 1 1 16.5 10.5 M15.2 15.2 L20 20',
  expand: 'M14 5 H19 V10 M19 5 L13.5 10.5 M10 19 H5 V14 M5 19 L10.5 13.5',
  collapse: 'M19 10 H14 V5 M14 10 L19.5 4.5 M5 14 H10 V19 M10 14 L4.5 19.5',
};

const ACTIVE_FILL_PATHS: Partial<Record<JournalIconName, string>> = {
  today: 'M4 9 H20 V19 Q20 21 18 21 H6 Q4 21 4 19 Z',
  nest: 'M3 12 L2 4 Q2 2 8 7 Q12 6 16 7 Q22 2 22 4 L21 12 Q24 21 12 21 Q0 21 3 12 Z',
  review: 'M3 19 L3 6 Q6 4 12 7 Q18 4 21 6 V19 Q17 17 12 20 Q7 17 3 19 Z',
  album: 'M5 4 L19 2 L21 19 L7 21 Z',
};

export interface JournalIconProps {
  name: JournalIconName;
  size?: number;
  color: string;
  active?: boolean;
  activeFill?: string;
  strokeWidth?: number;
}

export const JournalIcon = memo(function JournalIcon({
  name,
  size = 24,
  color,
  active = false,
  activeFill = '#FBE0BD',
  strokeWidth,
}: JournalIconProps) {
  const sw = strokeWidth ?? (name === 'more' || name === 'paw' ? 2.8 : 1.75);
  const fillPath = active ? ACTIVE_FILL_PATHS[name] : undefined;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      {fillPath ? <Path d={fillPath} fill={activeFill} /> : null}
      <Path d={PATHS[name]} stroke={color} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
});
