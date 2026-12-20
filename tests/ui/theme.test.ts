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

test('浅色保持暖纸松绿、深色保持深青夜窗与台灯暖金', () => {
  const light = themeFor('light');
  const dark = themeFor('dark');
  expect(light.colors.background).toBe('#FFFAF0');
  expect(light.colors.primary).toBe('#405B3F');
  expect(dark.colors.background).toBe('#15282B');
  expect(dark.colors.primary).toBe('#F6CF87');
});
