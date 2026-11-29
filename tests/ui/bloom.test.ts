import {
  budProgress,
  centerProgress,
  clamp01,
  easeOutBack,
  leafProgress,
  petalProgress,
  stemProgress,
} from '@/ui/motion/bloom';

const steps = Array.from({ length: 101 }, (_, i) => i / 100);

describe('bloom 生长曲线', () => {
  it('clamp01 把值限制在 0 到 1', () => {
    expect(clamp01(-1)).toBe(0);
    expect(clamp01(0.4)).toBe(0.4);
    expect(clamp01(3)).toBe(1);
  });

  it('easeOutBack 起点 0、终点 1，中途会冲过 1', () => {
    expect(easeOutBack(0)).toBeCloseTo(0, 10);
    expect(easeOutBack(1)).toBeCloseTo(1, 10);
    expect(easeOutBack(0.7)).toBeGreaterThan(1);
  });

  it('growth 为 0 时什么都没长出来，为 1 时全部到位', () => {
    expect(stemProgress(0)).toBe(0);
    expect(budProgress(0)).toBe(0);
    expect(centerProgress(0)).toBe(0);
    for (let k = 0; k < 5; k++) {
      expect(petalProgress(0, k)).toBeCloseTo(0, 10);
      expect(petalProgress(1, k)).toBeCloseTo(1, 10);
    }
    expect(stemProgress(1)).toBe(1);
    expect(budProgress(1)).toBe(1);
    expect(centerProgress(1)).toBe(1);
    expect(leafProgress(1, 0)).toBe(1);
    expect(leafProgress(1, 1)).toBe(1);
  });

  it('茎、叶、花苞、花心随 growth 单调不减', () => {
    const series: ((g: number) => number)[] = [
      stemProgress,
      budProgress,
      centerProgress,
      (g) => leafProgress(g, 0),
      (g) => leafProgress(g, 1),
    ];
    for (const fn of series) {
      for (let i = 1; i < steps.length; i++) expect(fn(steps[i])).toBeGreaterThanOrEqual(fn(steps[i - 1]));
    }
  });

  it('出现顺序：茎先于叶，叶先于花瓣，花心最后', () => {
    expect(stemProgress(0.3)).toBeGreaterThan(0);
    expect(leafProgress(0.3, 0)).toBeGreaterThan(0);
    expect(petalProgress(0.3, 0)).toBe(0);
    expect(centerProgress(0.5)).toBe(0);
    expect(petalProgress(0.5, 0)).toBeGreaterThan(0);
  });

  it('花瓣依次张开：同一时刻前面的花瓣比后面的更开', () => {
    const g = 0.55;
    for (let k = 1; k < 5; k++) expect(petalProgress(g, k - 1)).toBeGreaterThan(petalProgress(g, k));
  });

  it('叶片接力：第一片开完时第二片才开始', () => {
    expect(leafProgress(0.22, 0)).toBe(0);
    expect(leafProgress(0.45, 0)).toBeCloseTo(1, 10);
    expect(leafProgress(0.45, 1)).toBeCloseTo(0, 10);
    expect(leafProgress(0.68, 1)).toBeCloseTo(1, 10);
  });

  it('倒着走就是收回：growth 递减时花瓣先合上，茎最后缩回', () => {
    // 收回到 growth=0.4 时花瓣已全部闭合，但茎和叶还在
    for (let k = 0; k < 5; k++) expect(petalProgress(0.4, k)).toBe(0);
    expect(stemProgress(0.4)).toBeGreaterThan(0.5);
    expect(leafProgress(0.4, 0)).toBeGreaterThan(0);
  });
});
