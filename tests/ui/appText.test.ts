import { resolveTypeStyle } from '@/ui/tokens/typography';

describe('字体可用性样式', () => {
  it('自定义字体可用时保留 Inter 数字字体', () => {
    expect(resolveTypeStyle('numberL', true).fontFamily).toBe('Inter_600SemiBold');
  });

  it('自定义字体不可用时数字样式回退系统字体', () => {
    expect(resolveTypeStyle('numberL', false).fontFamily).toBeUndefined();
  });

  it('系统字体样式不创建多余副本', () => {
    expect(resolveTypeStyle('body', false)).toBe(resolveTypeStyle('body', true));
  });

  it('正文、辅助文字和微型文字使用各自的字号与行高', () => {
    expect(resolveTypeStyle('body', true)).toMatchObject({ fontSize: 16, lineHeight: 22 });
    expect(resolveTypeStyle('caption', true)).toMatchObject({ fontSize: 13, lineHeight: 18 });
    expect(resolveTypeStyle('micro', true)).toMatchObject({ fontSize: 12, lineHeight: 16 });
  });

  it('成就名称和进度使用相邻的字号层级', () => {
    expect(resolveTypeStyle('callout', true)).toMatchObject({ fontSize: 14, lineHeight: 20 });
    expect(resolveTypeStyle('label', true)).toMatchObject({ fontSize: 13, lineHeight: 18 });
  });
});
