/**
 * 搭子成长阶段、共同纪念与碰爪/周合照纯逻辑测试（覆盖 A16、D03 成长不倒退）。
 * 测试范围说明：仅验证 src/domain/dazi/growth.ts 纯函数，不涉及动效渲染或后端事务。
 */
import {
  applyFootprintBatch,
  buildKeepsakeSummary,
  evaluateDayTogether,
  evaluateWeekTogether,
  stageInfoOf,
} from '@/domain/dazi/growth';

describe('dazi/growth 阶段门槛、跨阶段补记与共同纪念（A16）', () => {
  test.each([
    [0, '到家', 3, 3, 0],
    [2, '到家', 3, 1, 0],
    [3, '认得你们', 10, 7, 0],
    [9, '认得你们', 10, 1, 0],
    [10, '小跟班', 30, 20, 0],
    [29, '小跟班', 30, 1, 0],
    [30, '好搭档', 90, 60, 0],
    [89, '好搭档', 90, 1, 0],
    [90, '老朋友', null, 0, 1],
    [119, '老朋友', null, 0, 1],
    [120, '老朋友', null, 0, 2],
  ])(
    'stageInfoOf(%d) => name=%s, next=%p, remaining=%d, lifeSlices=%d',
    (footprints, name, nextStageAt, remainingToNext, lifeSliceCount) => {
      const info = stageInfoOf(footprints);
      expect(info.name).toBe(name);
      expect(info.nextStageAt).toBe(nextStageAt);
      expect(info.remainingToNext).toBe(remainingToNext);
      expect(info.lifeSliceCount).toBe(lifeSliceCount);
    },
  );

  it('一队一天最多一枚脚印，同日多人/多次提交不倍增，已获脚印不倒退', () => {
    const res = applyFootprintBatch(
      2,
      ['2026-12-07', '2026-12-08'],
      ['2026-12-08', '2026-12-09', '2026-12-09', '2026-12-09', '2026-02-29'],
    );
    expect(res).toEqual({
      beforeFootprints: 2,
      afterFootprints: 3,
      addedDates: ['2026-12-09'],
      previousStage: '到家',
      currentStage: '认得你们',
      crossedStages: ['认得你们'],
      announceStage: '认得你们',
    });

    // 无新增日期或成绩撤销时，脚印数与阶段永不倒退
    const noRegress = applyFootprintBatch(3, ['2026-12-07', '2026-12-08', '2026-12-09'], []);
    expect(noRegress.afterFootprints).toBe(3);
    expect(noRegress.currentStage).toBe('认得你们');
    expect(noRegress.announceStage).toBeNull();
  });

  it('跨多阶段补记（例如 2 枚一次补到 11 枚）：crossedStages 记录全部，announceStage 仅播最高新阶段一次（A16）', () => {
    const incoming = [
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
      '2026-12-06',
      '2026-12-07',
      '2026-12-08',
      '2026-12-09',
    ];
    const res = applyFootprintBatch(2, [], incoming);
    expect(res.afterFootprints).toBe(11);
    expect(res.previousStage).toBe('到家');
    expect(res.currentStage).toBe('小跟班');
    expect(res.crossedStages).toEqual(['认得你们', '小跟班']);
    expect(res.announceStage).toBe('小跟班');
  });

  it('同日碰爪按不同成员去重计数', () => {
    expect(evaluateDayTogether(['u1', 'u1'])).toEqual({ activeCount: 1, pawTouch: false });
    expect(evaluateDayTogether(['u1', 'u2', 'u1'])).toEqual({ activeCount: 2, pawTouch: true });
    expect(evaluateDayTogether(['u1', 'u2', 'u3'])).toEqual({ activeCount: 3, pawTouch: true });
  });

  it('队员错开日期（不同天）仍解锁周合照，忽略 0 值与跨周日期（A16）', () => {
    const res = evaluateWeekTogether(
      [
        { memberId: 'u1', date: '2026-12-07', value: 1 },
        { memberId: 'u2', date: '2026-12-10', value: 1 },
        { memberId: 'u3', date: '2026-12-11', value: 0 }, // 撤销归零不算
        { memberId: 'u4', date: '2026-12-14', value: 1 }, // 下周不算
      ],
      '2026-12-09', // 任意该周日期会自动归一到周一 2026-12-07
    );
    expect(res).toEqual({
      weekMonday: '2026-12-07',
      weekTogether: true,
      participantCount: 2,
      uniqueDays: 2,
    });
  });

  it('共同纪念按免费/Pro 裁剪周数，离队/解散仅留无名阶段纪念', () => {
    const mondays = ['2026-11-23', '2026-11-30', '2026-12-07', '2026-12-07'];
    const freeSummary = buildKeepsakeSummary({
      pet: 'cat',
      footprints: 12,
      weekTogether: true,
      hasPro: false,
      recentTogetherMondays: mondays,
    });
    expect(freeSummary.visibleHistoryLimit).toBe(1);
    expect(freeSummary.visibleTogetherMondays).toEqual(['2026-12-07']);
    expect(freeSummary.extraLayoutsUnlocked).toBe(false);
    expect(freeSummary.anonymousOnly).toBe(true);

    const proSummary = buildKeepsakeSummary({
      pet: 'dog',
      footprints: 95,
      weekTogether: true,
      hasPro: true,
      recentTogetherMondays: mondays,
    });
    expect(proSummary.visibleHistoryLimit).toBe(12);
    expect(proSummary.visibleTogetherMondays).toEqual(['2026-12-07', '2026-11-30', '2026-11-23']);
    expect(proSummary.extraLayoutsUnlocked).toBe(true);
    expect(proSummary.lifeSliceCount).toBe(1);

    const detachedSummary = buildKeepsakeSummary({
      pet: 'cat',
      footprints: 35,
      weekTogether: true,
      hasPro: true,
      recentTogetherMondays: mondays,
      detached: true,
    });
    expect(detachedSummary.stage).toBe('好搭档');
    expect(detachedSummary.visibleTogetherMondays).toEqual([]);
    expect(detachedSummary.weekTogether).toBe(false);
  });
});
