/**
 * 窗边日记深浅主题：仅保留经过手工调校的「暖纸日间」与「深青夜窗」两套语义配色，
 * 保证全站按钮、插画、图表与悬浮玻璃层始终视觉统一。
 */
import { colorSchemes, type ColorScheme, type SemanticColors } from './colors';
import { ink, night, paper, sage } from './palette';

/** 兼容旧版偏好与备份里的字段类型，不再用于切换全局配色 */
export type ThemeColor = string;

const LIGHT_HEAT = ['#E7EDDC', '#C2D1B8', '#98B28E', '#6D8E66', sage[500]] as const;
const DARK_HEAT = ['#244046', '#566457', '#8B8968', '#C0AC77', sage.dark] as const;

export function themeFor(scheme: ColorScheme) {
  const dark = scheme === 'dark';
  const base = colorSchemes[scheme];

  const background = dark ? night.base : paper.base;
  const card = dark ? night.card : paper.card;
  const weak = dark ? night.weak : paper.mist;
  const hairline = dark ? night.hairline : ink[200];
  const shadow = dark ? '#081315' : '#42331C';

  const accent = dark ? sage.dark : sage[500];
  const primaryEdge = dark ? sage.darkDeep : sage[600];
  const onPrimary = dark ? '#241E18' : '#FFFAF0';
  const link = dark ? '#F8D89B' : sage[600];
  const accentSoft = dark ? '#2C494E' : paper.mist;
  const accentSofter = dark ? '#284448' : sage[50];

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
    chartBar: dark ? '#79A089' : '#64805C',
    focusRing: dark ? '#C6B07B' : '#687E66',
    hiddenBadge: dark ? '#264147' : '#DDD5C5',
    hiddenBadgeInk: dark ? '#D9D3C4' : '#5F5446',
    cardEdge: hairline,
    hairline,
    secondaryEdge: hairline,
    sunken: dark ? night.sunken : paper.sunken,
  };

  const heat = dark ? [...DARK_HEAT] : [...LIGHT_HEAT];
  const surfaces = {
    paper: background,
    glass: card,
    highlight: `linear-gradient(180deg, ${dark ? '#ffffff14' : '#ffffff26'}, #ffffff00 54%, #0000000a)`,
    raised: `0px 1px 2px ${shadow}${dark ? '38' : '08'}, 0px 4px 12px ${shadow}${dark ? '2c' : '0c'}`,
    pressed: `0px 1px 2px ${shadow}16`,
    action: `0px 2px 6px ${shadow}${dark ? '26' : '1a'}`,
    dock: `0px 8px 24px ${shadow}${dark ? '48' : '1c'}`,
  };

  return { scheme, colors, heat, surfaces };
}
