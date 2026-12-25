/**
 * 项目卡片 12 种颜色（低饱和现代莫兰迪/植物色系，兼容已有 colorId）。
 */
import { translate } from '@/i18n/core';

export const PROJECT_COLOR_IDS = [
  'strawberry',
  'cherry',
  'peach',
  'lemon',
  'matcha',
  'mint',
  'soda',
  'blueberry',
  'grape',
  'taro',
  'milktea',
  'cloud',
] as const;

export type ProjectColorId = (typeof PROJECT_COLOR_IDS)[number];

export interface ProjectColor {
  readonly name: string;
  /** 卡片头部色块、完成态填充 */
  base: string;
  /** 进度、分段环、深一阶强调 */
  deep: string;
  /** 完成后的卡片底（浅色模式）；深色模式用 base 的透明叠加 */
  tint: string;
  /** 落在 base 彩色块上的高对比文字色 */
  onBase: string;
}

const RAW_COLORS: Record<ProjectColorId, Omit<ProjectColor, 'name'>> = {
  strawberry: { base: '#D9788C', deep: '#B8566A', tint: '#F8EBEE', onBase: '#FFFFFF' },
  cherry: { base: '#D67A6E', deep: '#B5584C', tint: '#F8ECEA', onBase: '#FFFFFF' },
  peach: { base: '#DC9C72', deep: '#BA7A50', tint: '#F9F0EA', onBase: '#1A1D1C' },
  lemon: { base: '#DBB556', deep: '#B89234', tint: '#F9F4E6', onBase: '#1A1D1C' },
  matcha: { base: '#86B36B', deep: '#648F4B', tint: '#EEF4EA', onBase: '#1A1D1C' },
  mint: { base: '#5FAEA0', deep: '#3F8C7E', tint: '#E9F4F2', onBase: '#1A1D1C' },
  soda: { base: '#68A4CC', deep: '#4682AA', tint: '#EAF2F7', onBase: '#FFFFFF' },
  blueberry: { base: '#7788C9', deep: '#5667A8', tint: '#ECEFF7', onBase: '#FFFFFF' },
  grape: { base: '#9C84C7', deep: '#7A63A6', tint: '#F2EFF7', onBase: '#FFFFFF' },
  taro: { base: '#B28CB8', deep: '#8F6A96', tint: '#F4EFF5', onBase: '#FFFFFF' },
  milktea: { base: '#B89B82', deep: '#967A62', tint: '#F4F0EC', onBase: '#1A1D1C' },
  cloud: { base: '#9EA6AA', deep: '#7D8589', tint: '#EFF1F2', onBase: '#1A1D1C' },
};

export const projectColors: Record<ProjectColorId, ProjectColor> = Object.fromEntries(
  PROJECT_COLOR_IDS.map((id) => [
    id,
    {
      ...RAW_COLORS[id],
      get name() {
        return translate(`colors.${id}`, { ns: 'common' });
      },
    },
  ]),
) as Record<ProjectColorId, ProjectColor>;

/** 默认彩色块上的文字色 */
export const ON_PROJECT_COLOR = '#1A1D1C';
