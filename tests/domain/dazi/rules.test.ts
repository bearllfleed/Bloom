/**
 * 搭子核心规则纯逻辑测试（覆盖 D01–D04、A04、A09）。
 * 测试范围说明：仅验证 src/domain/dazi/rules.ts 同步纯函数与运行时输入校验，
 * 不覆盖 UI 交互、本机 SQLite 持久化、网络请求或商店沙盒回调。
 */
import type { Choice, Plan, Progress, Rule } from '@/domain/dazi/contract';
import {
  beijingDate,
  canSubmit,
  compatible,
  endDate,
  evaluateRoundOutcome,
  isValidAlias,
  isValidDate,
  isValidPet,
  isValidTheme,
  mondayOf,
  percent,
  phaseAt,
  shiftDay,
  stageOf,
  startDate,
  validateChoice,
  validatePlan,
  validateProgress,
} from '@/domain/dazi/rules';

/** 构造北京时间（UTC+8）毫秒时间戳，避免测试依赖宿主时区。 */
function bjMs(isoLocal: string): number {
  return Date.parse(`${isoLocal}+08:00`);
}

describe('dazi/rules 日期、跨年周一与时间窗边界（A09）', () => {
  test.each([
    ['2026-12-13', true],
    ['2024-02-29', true], // 闰年合法
    ['2026-02-29', false], // 平年非法
    ['2026-04-31', false],
    ['2026-13-01', false],
    ['2026-00-10', false],
    ['2026-1-01', false],
    ['2026/12/13', false],
    ['', false],
    [null, false],
    [20261213, false],
  ])('isValidDate(%p) => %s', (input, expected) => {
    expect(isValidDate(input)).toBe(expected);
  });

  test.each([
    ['2026-12-13T00:00:00.000', '2026-12-13'],
    ['2026-12-13T23:59:59.999', '2026-12-13'],
    ['2026-12-14T00:00:00.000', '2026-12-14'],
    ['2025-12-31T23:59:59.999', '2025-12-31'],
    ['2026-01-01T00:00:00.000', '2026-01-01'],
  ])('beijingDate(%s +08:00) => %s', (localIso, expected) => {
    expect(beijingDate(bjMs(localIso))).toBe(expected);
  });

  it('beijingDate / shiftDay / mondayOf 拒绝非法输入', () => {
    expect(() => beijingDate(Number.NaN)).toThrow(RangeError);
    expect(() => beijingDate(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(() => shiftDay('2026-02-29', 1)).toThrow(RangeError);
    expect(() => shiftDay('2026-12-13', 1.5)).toThrow(RangeError);
    expect(() => mondayOf('2026-02-29')).toThrow(RangeError);
  });

  test.each([
    ['2026-12-13', '2026-12-07'], // 周日 -> 同周周一
    ['2026-12-07', '2026-12-07'], // 周一 -> 自身
    ['2026-01-01', '2025-12-29'], // 跨年周四 -> 上年周一
    ['2027-01-03', '2026-12-28'], // 跨年周日 -> 上年周一
    ['2024-03-01', '2024-02-26'], // 闰年跨月
  ])('mondayOf(%s) => %s（含跨年与闰年）', (date, expected) => {
    expect(mondayOf(date)).toBe(expected);
  });

  test.each([
    ['2025-12-31', 1, '2026-01-01'],
    ['2026-01-01', -1, '2025-12-31'],
    ['2024-02-28', 1, '2024-02-29'],
    ['2024-02-28', 2, '2024-03-01'],
    ['2026-12-07', 13, '2026-12-20'],
  ])('shiftDay(%s, %d) => %s', (date, offset, expected) => {
    expect(shiftDay(date, offset)).toBe(expected);
  });

  it('startDate 与 endDate：周约定当日开始，挑战次日开始且含首尾', () => {
    const confirmNow = bjMs('2026-12-06T22:30:00.000');
    const privateRule: Rule = { mode: 'private' };
    const commonRule: Rule = { mode: 'common', theme: '运动', target: 3 };
    const challengeRule: Rule = {
      mode: 'challenge',
      theme: '阅读',
      length: 14,
      unit: 'seconds',
      target: 36_000,
    };

    expect(startDate(privateRule, confirmNow)).toBe('2026-12-06');
    expect(startDate(commonRule, confirmNow)).toBe('2026-12-06');
    expect(startDate(challengeRule, confirmNow)).toBe('2026-12-07');

    expect(endDate(privateRule, '2026-12-06')).toBeUndefined();
    expect(endDate(commonRule, '2026-12-06')).toBeUndefined();
    expect(endDate(challengeRule, '2026-12-07')).toBe('2026-12-20');
    expect(endDate(challengeRule, '2026-02-29')).toBeUndefined();
  });

  describe('挑战 12 月 7–20 日（14 天）阶段与 48h 宽限左闭右开边界（A09）', () => {
    const rule: Rule = {
      mode: 'challenge',
      theme: '阅读',
      length: 14,
      unit: 'seconds',
      target: 36_000,
    };
    const start = '2026-12-07';

    test.each([
      ['开局前一日仍属 active 阶段（但不可写）', '2026-12-06T23:59:59.000', 'active'],
      ['末日次日 03:59:59 为 active', '2026-12-21T03:59:59.000', 'active'],
      ['末日次日 04:00:00 恰好进入 settling', '2026-12-21T04:00:00.000', 'settling'],
      ['封存前 1 秒 12-23 03:59:59 仍为 settling', '2026-12-23T03:59:59.000', 'settling'],
      ['封存时刻 12-23 04:00:00 恰好进入 ended', '2026-12-23T04:00:00.000', 'ended'],
    ])('%s', (_label, nowIso, expected) => {
      expect(phaseAt(rule, start, bjMs(nowIso))).toBe(expected);
    });

    test.each([
      ['开局前不可提前写首日（未来不可写）', '2026-12-07', '2026-12-06T23:59:59.000', false],
      ['早于开局首日不可写', '2026-12-06', '2026-12-08T10:00:00.000', false],
      ['进行中当天可写', '2026-12-10', '2026-12-10T18:00:00.000', true],
      ['进行中未来日期不可写', '2026-12-11', '2026-12-10T23:59:59.000', false],
      ['末日后不能新增下一日（12-21）', '2026-12-21', '2026-12-21T03:00:00.000', false],
      ['末日次日 03:59:59 可补末日', '2026-12-20', '2026-12-21T03:59:59.000', true],
      ['宽限期内 12-23 03:59:59 仍可补首日与末日', '2026-12-07', '2026-12-23T03:59:59.000', true],
      ['封存时刻 12-23 04:00:00 恰好不可再补（左闭右开）', '2026-12-20', '2026-12-23T04:00:00.000', false],
      ['非法日期返回 false', '2026-02-29', '2026-12-10T10:00:00.000', false],
    ])('%s', (_label, date, nowIso, expected) => {
      expect(canSubmit(rule, start, date, bjMs(nowIso))).toBe(expected);
    });
  });

  describe('周约定周一至周日截止与 +48h 宽限（含本机 0/2/4 点归属日与跨年，A09）', () => {
    const rule: Rule = { mode: 'common', theme: '运动', target: 3 };
    const start = '2025-12-29';

    it('长期周约定无强制结束日，phaseAt 始终为 active', () => {
      expect(phaseAt(rule, start, bjMs('2026-01-10T10:00:00.000'))).toBe('active');
    });

    test.each([
      ['本机 02:00 切日：周一 01:30 归属周日（2026-01-04），开放可写', '2026-01-04', '2026-01-05T01:30:00.000', true],
      ['本机 02:00 切日：周一 03:00 归属新周一（2026-01-05），开放可写', '2026-01-05', '2026-01-05T03:00:00.000', true],
      ['跨年周 2025-12-31 在下周三 03:59:59（+48h 前 1 秒）仍可补', '2025-12-31', '2026-01-07T03:59:59.000', true],
      ['跨年周 2025-12-31 在下周三 04:00:00 恰好封存不可补', '2025-12-31', '2026-01-07T04:00:00.000', false],
      ['跨年周封存后，新一周 2026-01-05 仍可继续写', '2026-01-05', '2026-01-07T04:00:00.000', true],
      ['未来日期（快时区提前切日）不可写', '2026-01-08', '2026-01-07T22:00:00.000', false],
      ['生效前旧日期不可写', '2025-12-28', '2025-12-29T10:00:00.000', false],
    ])('%s', (_label, date, nowIso, expected) => {
      expect(canSubmit(rule, start, date, bjMs(nowIso))).toBe(expected);
    });
  });
});

describe('dazi/rules 方案、白名单、单位兼容与运行时输入校验（A04）', () => {
  test.each([
    ['合法各自坚持 2 人', { rule: { mode: 'private' }, pet: 'cat', capacity: 2 }, undefined, true],
    [
      '合法共同目标 1 天 3 人（免费上限）',
      { rule: { mode: 'common', theme: '运动', target: 1 }, pet: 'dog', capacity: 3 },
      3,
      true,
    ],
    [
      '合法共同目标 7 天 8 人（默认上限）',
      { rule: { mode: 'common', theme: '早睡', target: 7 }, pet: 'cat', capacity: 8 },
      undefined,
      true,
    ],
    [
      '合法时长挑战 10 分钟（600 秒）',
      { rule: { mode: 'challenge', theme: '阅读', length: 7, unit: 'seconds', target: 600 }, pet: 'cat', capacity: 2 },
      8,
      true,
    ],
    [
      '合法时长挑战 10000 分钟（600000 秒）',
      {
        rule: { mode: 'challenge', theme: '学习', length: 30, unit: 'seconds', target: 600_000 },
        pet: 'dog',
        capacity: 8,
      },
      8,
      true,
    ],
    [
      '合法计次挑战 1–1000 次',
      { rule: { mode: 'challenge', theme: '日常', length: 14, unit: 'count', target: 1000 }, pet: 'cat', capacity: 4 },
      8,
      true,
    ],
    [
      '合法人人达标 9/21 天',
      { rule: { mode: 'challenge', theme: '运动', length: 21, unit: 'days', target: 9 }, pet: 'dog', capacity: 2 },
      8,
      true,
    ],
    // 非法边界（A04）
    ['共同目标 0 天拒绝', { rule: { mode: 'common', theme: '运动', target: 0 }, pet: 'cat', capacity: 2 }, 8, false],
    ['共同目标 8 天拒绝', { rule: { mode: 'common', theme: '运动', target: 8 }, pet: 'cat', capacity: 2 }, 8, false],
    [
      '时长挑战 0 分钟拒绝',
      { rule: { mode: 'challenge', theme: '阅读', length: 14, unit: 'seconds', target: 0 }, pet: 'cat', capacity: 2 },
      8,
      false,
    ],
    [
      '时长挑战 9 分钟（540 秒）拒绝',
      { rule: { mode: 'challenge', theme: '阅读', length: 14, unit: 'seconds', target: 540 }, pet: 'cat', capacity: 2 },
      8,
      false,
    ],
    [
      '时长挑战 10001 分钟（600060 秒）拒绝',
      {
        rule: { mode: 'challenge', theme: '阅读', length: 14, unit: 'seconds', target: 600_060 },
        pet: 'cat',
        capacity: 2,
      },
      8,
      false,
    ],
    ['人数 1 人拒绝', { rule: { mode: 'private' }, pet: 'cat', capacity: 1 }, 8, false],
    ['人数 9 人拒绝', { rule: { mode: 'private' }, pet: 'cat', capacity: 9 }, 8, false],
    ['免费额度 3 人时请求 4 人拒绝', { rule: { mode: 'private' }, pet: 'cat', capacity: 4 }, 3, false],
    [
      '人人达标目标超过挑战天数拒绝',
      { rule: { mode: 'challenge', theme: '运动', length: 7, unit: 'days', target: 8 }, pet: 'cat', capacity: 2 },
      8,
      false,
    ],
    [
      '非白名单挑战天数 10 天拒绝',
      { rule: { mode: 'challenge', theme: '运动', length: 10, unit: 'days', target: 5 }, pet: 'cat', capacity: 2 },
      8,
      false,
    ],
    [
      '非白名单主题拒绝',
      { rule: { mode: 'common', theme: '自定义主题', target: 3 }, pet: 'cat', capacity: 2 },
      8,
      false,
    ],
    ['非白名单宠物拒绝', { rule: { mode: 'private' }, pet: 'rabbit', capacity: 2 }, 8, false],
    ['各自坚持携带额外 target 字段拒绝', { rule: { mode: 'private', target: 3 }, pet: 'cat', capacity: 2 }, 8, false],
    ['plan 携带额外字段拒绝', { rule: { mode: 'private' }, pet: 'cat', capacity: 2, extra: true }, 8, false],
    ['运行时传入 null 拒绝', null, 8, false],
    ['运行时传入数组拒绝', [], 8, false],
    ['非法 maxCapacity 配置拒绝', { rule: { mode: 'private' }, pet: 'cat', capacity: 2 }, 1, false],
  ])('validatePlan: %s => valid=%s', (_label, plan, maxCap, shouldBeValid) => {
    const err = validatePlan(plan as unknown as Plan, maxCap);
    if (shouldBeValid) {
      expect(err).toBeNull();
    } else {
      expect(typeof err).toBe('string');
      expect((err ?? '').length).toBeGreaterThan(0);
    }
  });

  test.each<[Rule, Choice['kind'], boolean]>([
    [{ mode: 'private' }, 'count', true],
    [{ mode: 'private' }, 'seconds', true],
    [{ mode: 'private' }, 'amount', true],
    [{ mode: 'common', theme: '运动', target: 3 }, 'amount', true],
    [{ mode: 'challenge', theme: '运动', length: 21, unit: 'days', target: 9 }, 'amount', true],
    [{ mode: 'challenge', theme: '阅读', length: 14, unit: 'seconds', target: 36_000 }, 'seconds', true],
    [{ mode: 'challenge', theme: '阅读', length: 14, unit: 'seconds', target: 36_000 }, 'count', false],
    [{ mode: 'challenge', theme: '阅读', length: 14, unit: 'seconds', target: 36_000 }, 'amount', false],
    [{ mode: 'challenge', theme: '运动', length: 14, unit: 'count', target: 100 }, 'count', true],
    [{ mode: 'challenge', theme: '运动', length: 14, unit: 'count', target: 100 }, 'seconds', false],
    [{ mode: 'challenge', theme: '运动', length: 14, unit: 'count', target: 100 }, 'amount', false],
  ])('compatible(%j, %s) => %s', (rule, kind, expected) => {
    expect(compatible(rule, kind)).toBe(expected);
  });

  it('validateChoice 拦截空项目、健康关联项目与错单位（A04）', () => {
    const secondsChallenge: Rule = { mode: 'challenge', theme: '阅读', length: 14, unit: 'seconds', target: 36_000 };
    expect(validateChoice(secondsChallenge, null)).toContain('选择');
    expect(
      validateChoice(secondsChallenge, {
        id: 'p1',
        name: '喝水',
        kind: 'amount',
        unavailable: '已关联健康数据的项目暂不参与搭子',
      }),
    ).toContain('健康');
    expect(validateChoice(secondsChallenge, { id: 'p2', name: '俯卧撑', kind: 'count' })).toContain('不匹配');
    expect(validateChoice(secondsChallenge, { id: 'p3', name: '阅读', kind: 'seconds' })).toBeNull();
  });

  it('白名单校验辅助函数', () => {
    expect(isValidAlias('小满')).toBe(true);
    expect(isValidAlias('陌生人')).toBe(false);
    expect(isValidTheme('运动')).toBe(true);
    expect(isValidTheme('加班')).toBe(false);
    expect(isValidPet('cat')).toBe(true);
    expect(isValidPet('bird')).toBe(false);
  });

  describe('validateProgress 回归校验（空 days、安全正整数 revision、private 周百分比严格对齐）', () => {
    // 2026-12-15（周二）12:00 +08:00：上周 2026-12-07 仍在 48h 宽限内（至 12-16 04:00），上上周 2026-11-30 已封存
    const now = bjMs('2026-12-15T12:00:00.000');
    const start = '2026-11-23';
    const privateRule: Rule = { mode: 'private' };
    const commonRule: Rule = { mode: 'common', theme: '运动', target: 3 };
    const countRule: Rule = { mode: 'challenge', theme: '日常', length: 30, unit: 'count', target: 10 };
    const secRule: Rule = { mode: 'challenge', theme: '阅读', length: 30, unit: 'seconds', target: 600 };

    test.each<[string, Rule, Progress, boolean]>([
      [
        'private 单周合法（含正常值）',
        privateRule,
        {
          revision: 1,
          days: [{ date: '2026-12-15', value: 1 }],
          percentages: [{ monday: '2026-12-14', value: 33 }],
        },
        true,
      ],
      [
        'private 单周撤销（value=0）且周百分比对齐合法',
        privateRule,
        {
          revision: Number.MAX_SAFE_INTEGER,
          days: [{ date: '2026-12-15', value: 0 }],
          percentages: [{ monday: '2026-12-14', value: 0 }],
        },
        true,
      ],
      [
        'private 跨周（上周日撤销 + 本周二新增）且两周百分比完全对齐合法',
        privateRule,
        {
          revision: 2,
          days: [
            { date: '2026-12-13', value: 0 },
            { date: '2026-12-15', value: 1 },
          ],
          percentages: [
            { monday: '2026-12-07', value: 67 },
            { monday: '2026-12-14', value: 33 },
          ],
        },
        true,
      ],
      [
        'private 拒绝空 days',
        privateRule,
        { revision: 1, days: [], percentages: [{ monday: '2026-12-14', value: 0 }] },
        false,
      ],
      ['common 拒绝空 days', commonRule, { revision: 1, days: [] }, false],
      ['revision 为 0 拒绝', commonRule, { revision: 0, days: [{ date: '2026-12-15', value: 1 }] }, false],
      [
        'revision 超过 MAX_SAFE_INTEGER 拒绝',
        commonRule,
        { revision: Number.MAX_SAFE_INTEGER + 1, days: [{ date: '2026-12-15', value: 1 }] },
        false,
      ],
      ['revision 为小数拒绝', commonRule, { revision: 1.5, days: [{ date: '2026-12-15', value: 1 }] }, false],
      ['private 缺失 percentages 拒绝', privateRule, { revision: 1, days: [{ date: '2026-12-15', value: 1 }] }, false],
      [
        'private 空 percentages 数组拒绝',
        privateRule,
        { revision: 1, days: [{ date: '2026-12-15', value: 1 }], percentages: [] },
        false,
      ],
      [
        'private 跨周缺少上周百分比拒绝',
        privateRule,
        {
          revision: 2,
          days: [
            { date: '2026-12-13', value: 1 },
            { date: '2026-12-15', value: 1 },
          ],
          percentages: [{ monday: '2026-12-14', value: 33 }],
        },
        false,
      ],
      [
        'private 多出无关开放周百分比拒绝',
        privateRule,
        {
          revision: 2,
          days: [{ date: '2026-12-15', value: 1 }],
          percentages: [
            { monday: '2026-12-07', value: 67 },
            { monday: '2026-12-14', value: 33 },
          ],
        },
        false,
      ],
      [
        'private 多出未来周百分比拒绝',
        privateRule,
        {
          revision: 2,
          days: [{ date: '2026-12-15', value: 1 }],
          percentages: [
            { monday: '2026-12-14', value: 33 },
            { monday: '2026-12-21', value: 0 },
          ],
        },
        false,
      ],
      [
        'private 多出已封存周百分比拒绝',
        privateRule,
        {
          revision: 2,
          days: [{ date: '2026-12-15', value: 1 }],
          percentages: [
            { monday: '2026-11-30', value: 100 },
            { monday: '2026-12-14', value: 33 },
          ],
        },
        false,
      ],
      [
        'private 周百分比使用非周一日期拒绝',
        privateRule,
        {
          revision: 1,
          days: [{ date: '2026-12-15', value: 1 }],
          percentages: [{ monday: '2026-12-15', value: 50 }],
        },
        false,
      ],
      [
        'private 重复周百分比拒绝',
        privateRule,
        {
          revision: 1,
          days: [{ date: '2026-12-15', value: 1 }],
          percentages: [
            { monday: '2026-12-14', value: 50 },
            { monday: '2026-12-14', value: 60 },
          ],
        },
        false,
      ],
      [
        'private 周百分比超 100 拒绝',
        privateRule,
        {
          revision: 1,
          days: [{ date: '2026-12-15', value: 1 }],
          percentages: [{ monday: '2026-12-14', value: 101 }],
        },
        false,
      ],
      [
        'common 携带 percentages 拒绝',
        commonRule,
        {
          revision: 1,
          days: [{ date: '2026-12-15', value: 1 }],
          percentages: [{ monday: '2026-12-14', value: 33 }],
        },
        false,
      ],
      ['common 计日值非 0/1 拒绝', commonRule, { revision: 1, days: [{ date: '2026-12-15', value: 2 }] }, false],
      [
        '重复日期拒绝',
        commonRule,
        {
          revision: 1,
          days: [
            { date: '2026-12-15', value: 1 },
            { date: '2026-12-15', value: 1 },
          ],
        },
        false,
      ],
      ['未来日期越窗拒绝', commonRule, { revision: 1, days: [{ date: '2026-12-16', value: 1 }] }, false],
      [
        '额外字段拒绝',
        commonRule,
        { revision: 1, days: [{ date: '2026-12-15', value: 1 }], projectName: '泄漏名' } as unknown as Progress,
        false,
      ],
      ['计次挑战合法', countRule, { revision: 1, days: [{ date: '2026-12-15', value: 5 }] }, true],
      ['计次挑战负数拒绝', countRule, { revision: 1, days: [{ date: '2026-12-15', value: -1 }] }, false],
      ['计时挑战合法', secRule, { revision: 1, days: [{ date: '2026-12-15', value: 600 }] }, true],
      ['计时挑战超单日上限拒绝', secRule, { revision: 1, days: [{ date: '2026-12-15', value: 90_000 }] }, false],
    ])('%s => valid=%s', (_label, rule, progress, shouldBeValid) => {
      const err = validateProgress(rule, start, progress, now);
      if (shouldBeValid) {
        expect(err).toBeNull();
      } else {
        expect(err).not.toBeNull();
      }
    });

    it('非法 start 或 now 返回错误', () => {
      expect(
        validateProgress(commonRule, '2026-02-29', { revision: 1, days: [{ date: '2026-12-15', value: 1 }] }, now),
      ).not.toBeNull();
      expect(
        validateProgress(commonRule, start, { revision: 1, days: [{ date: '2026-12-15', value: 1 }] }, Number.NaN),
      ).not.toBeNull();
    });
  });

  it('防御异常运行时输入：startDate / phaseAt / canSubmit / compatible / validatePlan', () => {
    expect(() => startDate(null as unknown as Rule, bjMs('2026-12-10T10:00:00.000'))).toThrow(RangeError);
    expect(() => startDate({ mode: 'unknown' } as unknown as Rule, bjMs('2026-12-10T10:00:00.000'))).toThrow(
      RangeError,
    );
    expect(phaseAt(null as unknown as Rule, '2026-12-07', bjMs('2026-12-10T10:00:00.000'))).toBe('ended');
    expect(phaseAt({ mode: 'unknown' } as unknown as Rule, '2026-12-07', bjMs('2026-12-10T10:00:00.000'))).toBe(
      'ended',
    );
    expect(
      phaseAt(
        { mode: 'challenge', theme: '阅读', length: 14, unit: 'seconds', target: 600 },
        '2026-02-29',
        bjMs('2026-12-10T10:00:00.000'),
      ),
    ).toBe('ended');
    expect(
      canSubmit({ mode: 'unknown' } as unknown as Rule, '2026-12-07', '2026-12-10', bjMs('2026-12-10T10:00:00.000')),
    ).toBe(false);
    expect(compatible(null as unknown as Rule, 'count')).toBe(false);
    expect(compatible({ mode: 'private' }, 'bad' as unknown as Choice['kind'])).toBe(false);
    expect(
      validatePlan({
        rule: { mode: 'challenge', theme: '日常', length: 7, unit: 'count', target: 0 },
        pet: 'cat',
        capacity: 2,
      }),
    ).not.toBeNull();
    expect(
      validatePlan({
        rule: { mode: 'challenge', theme: '日常', length: 7, unit: 'count', target: 1001 },
        pet: 'cat',
        capacity: 2,
      }),
    ).not.toBeNull();
    expect(
      validatePlan({
        rule: { mode: 'challenge', theme: '日常', length: 7, unit: 'bad', target: 10 },
        pet: 'cat',
        capacity: 2,
      } as unknown as Plan),
    ).not.toBeNull();
    expect(
      validatePlan({
        rule: { mode: 'common', theme: '运动', target: 3, extra: 1 },
        pet: 'cat',
        capacity: 2,
      } as unknown as Plan),
    ).not.toBeNull();
  });
});

describe('dazi/rules 业务例子（D01–D04）', () => {
  it('D01 各自坚持：2/3 => 67%，4/5 => 80%，封顶 100%', () => {
    expect(percent(2, 3)).toBe(67);
    expect(percent(4, 5)).toBe(80);
    expect(percent(6, 5)).toBe(100);
    expect(percent(0, 3)).toBe(0);
    expect(percent(-1, 3)).toBe(0);
    expect(percent(2, 0)).toBe(0);
    expect(percent(Number.NaN, 3)).toBe(0);

    const outcome = evaluateRoundOutcome({ mode: 'private' }, [
      { id: 'm1', value: percent(2, 3) },
      { id: 'm2', value: percent(4, 5) },
    ]);
    expect(outcome).toEqual({
      kind: 'weekly_private',
      memberPercents: [
        { id: 'm1', value: 67 },
        { id: 'm2', value: 80 },
      ],
    });
  });

  it('D02 共同目标每周 3 天：同日两笔去重、逐笔撤销后重算', () => {
    const rule: Rule = { mode: 'common', theme: '运动', target: 3 };
    // 模拟同日两笔（周二2笔、周五1笔、周日1笔）按日去重后为 3 天
    const distinctDays = (records: string[]) => new Set(records).size;

    const afterAll = distinctDays(['2026-12-08', '2026-12-08', '2026-12-11', '2026-12-13']);
    expect(evaluateRoundOutcome(rule, [{ id: 'a', value: afterAll }])).toEqual({
      kind: 'weekly_common',
      target: 3,
      members: [{ id: 'a', days: 3, reached: true }],
    });

    // 删周二一笔仍 3/3
    const afterDeleteOneTuesday = distinctDays(['2026-12-08', '2026-12-11', '2026-12-13']);
    expect(evaluateRoundOutcome(rule, [{ id: 'a', value: afterDeleteOneTuesday }])).toEqual({
      kind: 'weekly_common',
      target: 3,
      members: [{ id: 'a', days: 3, reached: true }],
    });

    // 删完周二变 2/3
    const afterDeleteAllTuesday = distinctDays(['2026-12-11', '2026-12-13']);
    expect(evaluateRoundOutcome(rule, [{ id: 'a', value: afterDeleteAllTuesday }])).toEqual({
      kind: 'weekly_common',
      target: 3,
      members: [{ id: 'a', days: 2, reached: false }],
    });
  });

  it('D03 共同挑战 600 分钟（36000 秒）：575 + 25 => 600 达标，撤销回到 575', () => {
    const rule: Rule = {
      mode: 'challenge',
      theme: '阅读',
      length: 14,
      unit: 'seconds',
      target: 600 * 60,
    };

    const reached = evaluateRoundOutcome(rule, [
      { id: 'a', value: 575 * 60 },
      { id: 'b', value: 25 * 60 },
    ]);
    expect(reached).toEqual({
      kind: 'challenge_team',
      unit: 'seconds',
      target: 36_000,
      endedEarlyByMemberChange: false,
      total: 36_000,
      reached: true,
      progressPercent: 100,
    });

    const reverted = evaluateRoundOutcome(rule, [
      { id: 'a', value: 575 * 60 },
      { id: 'b', value: 0 },
    ]);
    expect(reverted).toEqual({
      kind: 'challenge_team',
      unit: 'seconds',
      target: 36_000,
      endedEarlyByMemberChange: false,
      total: 34_500,
      reached: false,
      progressPercent: 96,
    });
  });

  it('D04 人人达标各 9 天：甲 12、乙 6 => 甲达标、乙 6/9，不宣布全员成功；成员变动也不补发全员达标', () => {
    const rule: Rule = {
      mode: 'challenge',
      theme: '运动',
      length: 21,
      unit: 'days',
      target: 9,
    };

    const partial = evaluateRoundOutcome(rule, [
      { id: 'a', value: 12 },
      { id: 'b', value: 6 },
    ]);
    expect(partial).toEqual({
      kind: 'challenge_days',
      target: 9,
      endedEarlyByMemberChange: false,
      allReached: false,
      members: [
        { id: 'a', days: 12, reached: true },
        { id: 'b', days: 6, reached: false },
      ],
    });

    // 即使剩余两人均达标，若中途发生退赛/移除，也不宣布全员成功
    const memberChanged = evaluateRoundOutcome(
      rule,
      [
        { id: 'a', value: 12 },
        { id: 'b', value: 10 },
      ],
      true,
    );
    expect(memberChanged).toMatchObject({
      kind: 'challenge_days',
      endedEarlyByMemberChange: true,
      allReached: false,
    });
  });

  test.each([
    [-1, '到家'],
    [0, '到家'],
    [2, '到家'],
    [3, '认得你们'],
    [9, '认得你们'],
    [10, '小跟班'],
    [29, '小跟班'],
    [30, '好搭档'],
    [89, '好搭档'],
    [90, '老朋友'],
    [150, '老朋友'],
  ])('stageOf(%d) => %s', (footprints, expected) => {
    expect(stageOf(footprints)).toBe(expected);
  });
});
