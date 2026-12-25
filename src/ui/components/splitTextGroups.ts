const HAS_CJK_RE = /[\u3000-\u9fff\uf900-\ufaff]/;

export function hasCjkText(text: string): boolean {
  return HAS_CJK_RE.test(text);
}

export function splitCharacters(text: string): string[] {
  return Array.from(text);
}

/**
 * 将标题拆分为不可行内截断的分组（英文按词+尾随空格分组，中文按单字分组）。
 */
export function splitTextGroups(text: string): { chars: string[]; startIndex: number }[] {
  if (HAS_CJK_RE.test(text)) {
    return Array.from(text).map((ch, idx) => ({ chars: [ch], startIndex: idx }));
  }
  const tokens = text.match(/\S+\s*|\s+/g) ?? [];
  const groups: { chars: string[]; startIndex: number }[] = [];
  let cursor = 0;
  for (const token of tokens) {
    const chars = Array.from(token);
    groups.push({ chars, startIndex: cursor });
    cursor += chars.length;
  }
  return groups;
}
