import type { ThemeId } from '@/domain/membership/appearance';
import { applyPalette } from './appearance';
import { colorSchemes, type ColorScheme, type SemanticColors } from './colors';
import { ink, night, paper, sage } from './palette';

/** 兼容旧版偏好与备份里的字段类型，读取时验证主题 ID */
export type ThemeColor = string;

const LIGHT_HEAT = ['#E7EDDC', '#C2D1B8', '#98B28E', '#6D8E66', sage[500]] as const;
const DARK_HEAT = [night.weak, '#4B564B', '#657860', '#859B7B', sage.dark] as const;

export function themeFor(scheme: ColorScheme, id: ThemeId = 'sage') {
  const dark = scheme === 'dark';
  const base = colorSchemes[scheme];

  const background = dark ? night.base : paper.base;
  const card = dark ? night.card : paper.card;
  const weak = dark ? night.weak : paper.mist;
  const hairline = dark ? night.hairline : ink[200];
  const shadow = dark ? '#09090A' : '#42331C';

  const accent = dark ? sage.dark : sage[500];
  const primaryEdge = dark ? sage.darkDeep : sage[600];
  const onPrimary = dark ? '#1C211B' : '#FFFAF0';
  const link = dark ? sage.dark : sage[600];
  const accentSoft = dark ? '#343C33' : paper.mist;
  const accentSofter = dark ? '#2B302B' : sage[50];

  const colors: SemanticColors = {
    ...base,
    accent,
    background,
    card,
    weak,
    shadow,
    primary: accent,
    primaryEdge,
    onPrimary,
    link,
    accentSoft,
    accentSofter,
    chartBar: dark ? '#8CA980' : '#64805C',
    focusRing: dark ? '#ABC5A0' : '#687E66',
    hiddenBadge: dark ? night.weak : '#DDD5C5',
    hiddenBadgeInk: dark ? night.text : '#5F5446',
    cardEdge: hairline,
    hairline,
    secondaryEdge: hairline,
    sunken: dark ? night.sunken : paper.sunken,
  };

  const heat = id !== 'sage' ? applyPalette(colors, scheme, id) : dark ? [...DARK_HEAT] : [...LIGHT_HEAT];
  const surfaces = {
    paper: colors.background,
    glass: colors.card,
    highlight: `linear-gradient(180deg, ${dark ? '#ffffff14' : '#ffffff26'}, #ffffff00 54%, #0000000a)`,
    raised: `0px 1px 2px ${shadow}${dark ? '38' : '08'}, 0px 4px 12px ${shadow}${dark ? '2c' : '0c'}`,
    pressed: `0px 1px 2px ${shadow}16`,
    action: `0px 2px 6px ${shadow}${dark ? '26' : '1a'}`,
    dock: `0px 8px 24px ${shadow}${dark ? '48' : '1c'}`,
  };

  return { scheme, colors, heat, surfaces };
}
