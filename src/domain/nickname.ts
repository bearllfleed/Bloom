/** 仅有空白、零宽字符或变体选择符的名字没有可显示内容。 */
export function normalizeNickname(value: unknown): string {
  if (typeof value !== 'string') return '';
  const name = value.trim();
  return /[^\s\p{Cf}\p{Cc}\p{Variation_Selector}]/u.test(name) ? name : '';
}
