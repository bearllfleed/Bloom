import type { ThemeId } from '@/domain/membership/appearance';
import type { ColorScheme, SemanticColors } from './colors';

const palettes = {
  dew: { light: ['#F3FAF3', '#FCFFFA', '#22604B', '#9A4B2B'], dark: ['#14231E', '#20322A', '#93DAB8', '#F6AF83'] },
  peach: { light: ['#FFF5F0', '#FFFCF9', '#974231', '#8A3650'], dark: ['#291C1C', '#382625', '#FFB397', '#F7A4BE'] },
  sea: { light: ['#F1F9FE', '#FAFDFF', '#235C81', '#965020'], dark: ['#14202D', '#202E3E', '#94CEEE', '#FBC181'] },
  moonlight: {
    light: ['#F8F5FF', '#FEFCFF', '#644497', '#923761'],
    dark: ['#201B2E', '#2E273F', '#CEB6FF', '#F6ACC8'],
  },
} as const;
function mix(a: string, b: string, t: number) {
  return (
    '#' +
    [1, 3, 5]
      .map((i) => {
        const channel = (hex: string) => parseInt(hex.slice(i, i + 2), 16);
        return Math.round(channel(a) * (1 - t) + channel(b) * t)
          .toString(16)
          .padStart(2, '0');
      })
      .join('')
  );
}

/** 仅修改本次生成的颜色对象，保留错误、警告及专注界面的语义。 */
export function applyPalette(colors: SemanticColors, scheme: ColorScheme, id: Exclude<ThemeId, 'sage'>) {
  const [background, card, primary, emphasis] = palettes[id][scheme];
  const tint = (n: number) => mix(background, primary, n);
  const weak = tint(0.12);
  const hairline = tint(0.21);
  const dark = scheme === 'dark';
  Object.assign(colors, {
    background,
    card,
    primary,
    accent: primary,
    emphasis,
    link: primary,
    primaryEdge: mix(primary, '#000000', 0.21),
    onPrimary: dark ? '#17171D' : '#FFFFFF',
    accentSoft: weak,
    accentSofter: tint(0.06),
    weak,
    journalBg: tint(0.08),
    sunken: tint(0.07),
    hairline,
    cardEdge: hairline,
    secondaryEdge: hairline,
    tabPill: mix(background, emphasis, 0.13),
    chartBar: tint(0.85),
    focusRing: primary,
    petal: emphasis,
    recordDot: emphasis,
    textSecondary: dark ? '#C4C5CB' : '#585462',
    textMuted: dark ? '#B6B6C1' : '#676270',
  } satisfies Partial<SemanticColors>);
  return [weak, tint(0.32), tint(0.53), tint(0.76), primary];
}
