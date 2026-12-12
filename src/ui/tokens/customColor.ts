import type { ProjectColor } from './projectColors';
export const validColor = (value: string) => /^#[0-9a-f]{6}$/i.test(value);
export function luminance(value: string) {
  const [red, green, blue] = [1, 3, 5].map((offset) => {
    const part = parseInt(value.slice(offset, offset + 2), 16) / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return red * 0.2126 + green * 0.7152 + blue * 0.0722;
}
export function blend(value: string, amount: number) {
  return (
    '#' +
    [1, 3, 5]
      .map((offset) => {
        const part = parseInt(value.slice(offset, offset + 2), 16);
        return Math.round(amount > 0 ? part + (255 - part) * amount : part * (1 + amount))
          .toString(16)
          .padStart(2, '0');
      })
      .join('')
  );
}
export function customColor(base: string): ProjectColor {
  return {
    name: base,
    base,
    deep: blend(base, -0.48),
    tint: blend(base, 0.86),
    onBase: luminance(base) > 0.179 ? '#000000' : '#FFFFFF',
  };
}
