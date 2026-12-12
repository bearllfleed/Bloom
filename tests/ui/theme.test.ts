import { resolveCustomTheme, resolveThemeColor, themeChoices, themeFor } from '@/ui/tokens/themes';

function luminance(hex: string) {
  const [red, green, blue] = [1, 3, 5].map((offset) => {
    const channel = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return red * 0.2126 + green * 0.7152 + blue * 0.0722;
}

test.each(['light', 'dark'] as const)('%s 下主题色同步用于主按钮和热力图，文字对比度足够', (scheme) => {
  const themes = themeChoices.map((choice) => themeFor(scheme, choice));
  expect(new Set(themes.map(({ colors }) => colors.accent)).size).toBeGreaterThanOrEqual(5);
  for (const { colors, heat } of themes) {
    expect(colors.primary).toBe(colors.accent);
    expect(heat[0]).toBe(colors.weak);
    expect(heat[4]).toBe(colors.accent);
    const ratio = (luminance(colors.onPrimary) + 0.05) / (luminance(colors.primary) + 0.05);
    expect(Math.max(ratio, 1 / ratio)).toBeGreaterThanOrEqual(4.5);
  }
});

test('缺少主题色的旧备份和未知配色回退到默认松绿', () => {
  expect(resolveThemeColor(undefined)).toBe('sage');
  expect(resolveThemeColor('unknown')).toBe('sage');
  expect(resolveThemeColor('ocean')).toBe('ocean');
});

test.each(['#FFFFFF', '#000000', '#FFFF00', '#0000FF', '#FF0077', '#123456'])(
  '自定义 %s 在浅深模式下均满足文字对比度',
  (hex) => {
    for (const scheme of ['light', 'dark'] as const) {
      const { colors, heat } = themeFor(scheme, 'sage', hex);
      const contrast = (first: string, second: string) => {
        const left = luminance(first) + 0.05;
        const right = luminance(second) + 0.05;
        return Math.max(left / right, right / left);
      };
      expect(contrast(colors.primary, colors.onPrimary)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(colors.accentSofter, colors.link)).toBeGreaterThanOrEqual(4.5);
      expect(heat.at(-1)).toBe(colors.accent);
    }
  },
);

test('无效自定义颜色回退到当前预设', () => {
  expect(resolveCustomTheme(' aBcDef ')).toBe('#ABCDEF');
  expect(resolveCustomTheme('#FFF')).toBeNull();
  expect(themeFor('dark', 'ocean', 'junk')).toEqual(themeFor('dark', 'ocean'));
});
