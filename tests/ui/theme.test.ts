import { themeFor } from '@/ui/tokens/themes';

function luminance(hex: string) {
  const [red, green, blue] = [1, 3, 5].map((offset) => {
    const channel = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return red * 0.2126 + green * 0.7152 + blue * 0.0722;
}

function contrast(first: string, second: string) {
  const left = luminance(first) + 0.05;
  const right = luminance(second) + 0.05;
  return Math.max(left / right, right / left);
}

test.each(['light', 'dark'] as const)('%s 下保持单一窗边日记配色且关键文字对比度足够', (scheme) => {
  const { colors, heat } = themeFor(scheme);
  expect(colors.primary).toBe(colors.accent);
  expect(heat).toHaveLength(5);
  expect(heat[0]).toBe(colors.weak);
  expect(heat[4]).toBe(colors.accent);
  expect(contrast(colors.primary, colors.onPrimary)).toBeGreaterThanOrEqual(4.5);
  expect(contrast(colors.accentSofter, colors.link)).toBeGreaterThanOrEqual(4.5);
  expect(contrast(colors.background, colors.text)).toBeGreaterThanOrEqual(7);
});

test('浅色保持暖纸松绿、深色保持暖炭灰与鼠尾草绿', () => {
  const light = themeFor('light');
  const dark = themeFor('dark');
  expect(light.colors.background).toBe('#FFFAF0');
  expect(light.colors.primary).toBe('#405B3F');
  expect(dark.colors.background).toBe('#1C1C1E');
  expect(dark.colors.primary).toBe('#A5BC98');
  expect(dark.colors.card).toBe('#28282B');
  expect(dark.colors.text).toBe('#E9E7E3');
  expect(dark.colors.textSecondary).toBe('#A5A39F');
  expect(dark.colors.emphasis).toBe('#E6A477');
  expect(dark.colors.focusBg).toBe('#112A30');
  expect(dark.colors.focusGold).toBe('#F6CF87');
  for (const surface of [dark.colors.background, dark.colors.card, dark.colors.sunken]) {
    expect(contrast(surface, dark.colors.textSecondary)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(surface, dark.colors.primary)).toBeGreaterThanOrEqual(4.5);
  }
});

describe.each(['dew', 'peach', 'sea', 'moonlight'] as const)('%s', (id) => {
  test.each(['light', 'dark'] as const)('%s 预览隔离与主题对比度', (scheme) => {
    const original = themeFor(scheme);
    const { colors, heat } = themeFor(scheme, id);
    expect(colors.primary).not.toBe(original.colors.primary);
    expect(heat).toHaveLength(5);
    expect(heat[4]).toBe(colors.primary);
    expect(contrast(colors.primary, colors.onPrimary)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colors.link, colors.accentSofter)).toBeGreaterThanOrEqual(4.5);
    for (const surface of [colors.background, colors.card, colors.sunken]) {
      expect(contrast(colors.text, surface)).toBeGreaterThanOrEqual(7);
      expect(contrast(colors.textSecondary, surface)).toBeGreaterThanOrEqual(4.5);
    }
    expect(themeFor(scheme)).toEqual(original);
  });
});
