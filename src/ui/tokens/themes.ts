import { colorSchemes, type ColorScheme, type SemanticColors } from './colors';
import { luminance, validColor } from './customColor';
import { sage } from './palette';

export const themeSwatches = {
  sage: { light: sage[500], dark: sage.dark },
  ocean: { light: '#2666AF', dark: '#83BFFF' },
  iris: { light: '#7251AE', dark: '#BEA2FA' },
  rose: { light: '#A63E68', dark: '#F896B7' },
  amber: { light: '#A24E20', dark: '#FFB179' },
  slate: { light: '#45546A', dark: '#ADC0DB' },
} as const;

export type ThemeColor = keyof typeof themeSwatches;
export const themeChoices = Object.keys(themeSwatches) as ThemeColor[];

export function resolveThemeColor(value: unknown): ThemeColor {
  return themeChoices.find((choice) => choice === value) ?? 'sage';
}

function mix(from: string, to: string, ratio: number): string {
  if (ratio === 0) return from;
  if (ratio === 1) return to;
  const channels = [1, 3, 5].map((offset) => {
    const start = parseInt(from.slice(offset, offset + 2), 16);
    const end = parseInt(to.slice(offset, offset + 2), 16);
    return Math.round(start + (end - start) * ratio)
      .toString(16)
      .padStart(2, '0');
  });
  return `#${channels.join('')}`;
}

export function resolveCustomTheme(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const hex = `#${value.trim().replace(/^#/, '').toUpperCase()}`;
  return validColor(hex) ? hex : null;
}

function accessibleAccent(hex: string, scheme: ColorScheme) {
  const dark = scheme === 'dark';
  const reference = luminance(dark ? '#27282D' : '#E9E9EB');
  for (let step = 0; step <= 100; step++) {
    const candidate = mix(hex, dark ? '#FFFFFF' : '#000000', step / 100);
    const level = luminance(candidate);
    const ratio = dark ? (level + 0.05) / (reference + 0.05) : (reference + 0.05) / (level + 0.05);
    if (ratio >= 4.5) return candidate;
  }
  return themeSwatches.sage[scheme];
}

export function themeFor(scheme: ColorScheme, choice: ThemeColor, customTheme?: string | null) {
  const dark = scheme === 'dark';
  const base = colorSchemes[scheme];
  const custom = resolveCustomTheme(customTheme);
  const swatch = custom
    ? { light: accessibleAccent(custom, 'light'), dark: accessibleAccent(custom, 'dark') }
    : themeSwatches[choice];
  const accent = swatch[scheme];
  const background = mix(dark ? '#101114' : '#F8F8FA', accent, dark ? 0.04 : 0.045);
  const card = dark ? mix('#1D1E22', accent, 0.045) : '#FFFFFF';
  const weak = mix(background, accent, dark ? 0.115 : 0.068);
  const shadow = dark ? '#030407' : mix('#13181F', accent, 0.42);
  const colors: SemanticColors = {
    ...base,
    accent,
    background,
    card,
    weak,
    shadow,
    primary: accent,
    primaryEdge: mix(accent, '#000000', dark ? 0.14 : 0.18),
    onPrimary: dark ? '#11141A' : '#FFFFFF',
    link: mix(accent, dark ? '#FFFFFF' : '#000000', 0.12),
    accentSoft: mix(card, accent, dark ? 0.21 : 0.15),
    accentSofter: mix(card, accent, dark ? 0.12 : 0.08),
    chartBar: mix(accent, card, 0.16),
    focusRing: mix(accent, card, 0.22),
    toastAction: dark ? swatch.light : swatch.dark,
    hiddenBadge: mix(shadow, accent, dark ? 0.32 : 0.44),
    hiddenBadgeInk: mix('#FFFFFF', accent, 0.12),
    cardEdge: mix(card, accent, dark ? 0.16 : 0.14),
    hairline: mix(background, accent, dark ? 0.2 : 0.13),
    secondaryEdge: mix(card, accent, dark ? 0.24 : 0.22),
    sunken: mix(background, accent, dark ? 0.09 : 0.04),
  };
  const heat = [0, 0.2, 0.43, 0.7, 1].map((step) => mix(weak, accent, step));
  const surfaces = {
    paper: `linear-gradient(160deg, ${mix(background, accent, dark ? 0.075 : 0.08)}, ${background} 44%)`,
    glass: `linear-gradient(165deg, ${mix(card, '#FFFFFF', dark ? 0.055 : 0)}, ${card} 56%, ${mix(card, accent, 0.035)})`,
    highlight: `linear-gradient(180deg, ${dark ? '#ffffff19' : '#ffffff1c'}, #ffffff00 54%, #0000000c)`,
    raised: `0px 1px 2px ${shadow}${dark ? '42' : '0a'}, 0px 5px 13px ${shadow}${dark ? '36' : '0d'}`,
    pressed: `0px 1px 2px ${shadow}18`,
    action: `0px 2px 0px ${colors.primaryEdge}, 0px 4px 9px ${accent}${dark ? '20' : '33'}`,
    dock: `0px -4px 18px ${shadow}${dark ? '45' : '12'}`,
  };
  return { scheme, colors, heat, surfaces };
}
