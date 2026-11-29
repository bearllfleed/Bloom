/**
 * 徽章底座绘制（设计规范 7.3）：按 baseGeometry 的分层依次画
 * 后置部件 → 外轮廓 → 内芯 → 虚线缝线 → 前置部件 → 左上高光 → 缎带。
 * 精细稿的墨线为 5、内芯线为 3；颜色全部来自等级配色。
 * 未获得时用墨色剪影：底座填墨 100，只保留有描边的轮廓部件，不画缎带、高光和小圆点。
 */
import { Ellipse, G, Path } from 'react-native-svg';

import type { BadgeBase as BadgeBaseId } from '@/domain/achievement/catalog';

import type { BaseLayer, BaseTone } from './baseGeometry';
import { BADGE_PALETTE, type BadgeTierColors } from './tokens';
import { BADGE_RIBBON_PATHS, badgeBasePaths } from './visual';

export interface BadgeBaseProps {
  base: BadgeBaseId;
  colors: BadgeTierColors;
  /** 未获得：只保留墨色块，不再叠缎带 */
  silhouette?: boolean;
}

function pick(tone: Exclude<BaseTone, 'none'>, colors: BadgeTierColors): string {
  switch (tone) {
    case 'primary':
      return colors.primary;
    case 'deep':
      return colors.deep;
    case 'soft':
      return colors.soft;
    case 'ink':
      return colors.ink;
    case 'white':
      return BADGE_PALETTE.white;
    case 'lemon':
      return BADGE_PALETTE.lemon;
    case 'berry':
      return BADGE_PALETTE.berry;
    case 'berrySoft':
      return BADGE_PALETTE.berrySoft;
    case 'leaf':
      return BADGE_PALETTE.success;
    case 'leafLight':
      return BADGE_PALETTE.mint;
  }
}

function fillOf(tone: BaseTone | undefined, colors: BadgeTierColors, silhouette: boolean) {
  if (!tone || tone === 'none') return 'none';
  return silhouette ? colors.primary : pick(tone, colors);
}

function strokeOf(tone: BaseTone | undefined, colors: BadgeTierColors, silhouette: boolean) {
  if (!tone || tone === 'none') return 'none';
  if (silhouette) return tone === 'ink' ? colors.ink : colors.deep;
  return pick(tone, colors);
}

function BaseLayerPath({
  layer,
  colors,
  silhouette,
}: {
  layer: BaseLayer;
  colors: BadgeTierColors;
  silhouette: boolean;
}) {
  if (silhouette && (!layer.stroke || layer.stroke === 'none')) return null;
  return (
    <Path
      d={layer.d}
      fill={fillOf(layer.fill, colors, silhouette)}
      stroke={strokeOf(layer.stroke, colors, silhouette)}
      strokeWidth={layer.width ?? 5}
      strokeDasharray={layer.dash}
      opacity={layer.opacity}
      transform={layer.transform}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );
}

export function BadgeBase({ base, colors, silhouette = false }: BadgeBaseProps) {
  const shape = badgeBasePaths(base);
  const inner =
    shape.inner && !silhouette ? (
      <Path
        d={shape.inner}
        fill="none"
        stroke={colors.deep}
        strokeWidth={2}
        strokeDasharray="2 8"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity={0.75}
      />
    ) : null;
  const body = (
    <G>
      {shape.back?.map((layer, i) => (
        <BaseLayerPath key={`back-${i}`} layer={layer} colors={colors} silhouette={silhouette} />
      ))}
      <Path
        d={shape.path}
        fill={fillOf(shape.pathFill ?? 'primary', colors, silhouette)}
        stroke={strokeOf(shape.pathStroke ?? 'ink', colors, silhouette)}
        strokeWidth={5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {shape.innerUnder ? inner : null}
      <Path
        d={shape.face}
        fill={fillOf(shape.faceFill ?? 'soft', colors, silhouette)}
        stroke={strokeOf(shape.faceStroke ?? 'deep', colors, silhouette)}
        strokeWidth={shape.faceWidth ?? 3}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {shape.innerUnder ? null : inner}
      {shape.front?.map((layer, i) => (
        <BaseLayerPath key={`front-${i}`} layer={layer} colors={colors} silhouette={silhouette} />
      ))}
      {!silhouette && shape.shine ? (
        <Ellipse
          cx={shape.shine.cx}
          cy={shape.shine.cy}
          rx={6.5}
          ry={3}
          transform={`rotate(${shape.shine.rotate} ${shape.shine.cx} ${shape.shine.cy})`}
          fill={BADGE_PALETTE.white}
          opacity={0.9}
        />
      ) : null}
    </G>
  );
  return (
    <G>
      {shape.tilt ? <G transform={`rotate(${shape.tilt} 100 100)`}>{body}</G> : body}
      {!silhouette && !shape.nativeRibbon ? <BadgeRibbon colors={colors} /> : null}
    </G>
  );
}

/** 底部缎带：两条飘带用主色、主带用深色，带缝线与高光（对应 badge/decor/ribbon.svg） */
function BadgeRibbon({ colors }: { colors: BadgeTierColors }) {
  return (
    <G stroke={colors.ink} strokeWidth={4} strokeLinejoin="round" strokeLinecap="round">
      <Path d={BADGE_RIBBON_PATHS.tailLeft} fill={colors.primary} />
      <Path d={BADGE_RIBBON_PATHS.tailRight} fill={colors.primary} />
      <Path d={BADGE_RIBBON_PATHS.band} fill={colors.deep} />
      <Path
        d="M58 160H142"
        fill="none"
        stroke={BADGE_PALETTE.white}
        strokeWidth={2}
        strokeDasharray="3 7"
        opacity={0.7}
      />
      <Ellipse cx={64} cy={153} rx={6} ry={2.2} fill={BADGE_PALETTE.white} stroke="none" opacity={0.85} />
    </G>
  );
}
