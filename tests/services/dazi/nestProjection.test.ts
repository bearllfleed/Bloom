import { computeProjectSnapshot, listNestChoices, stripSnapshotForVisibility } from '@/services/dazi/nestProjection';
import type { LocalDate, ProjectEntity } from '@/domain/types';

import { makeProject } from './helpers';

describe('搭子小窝 V2 个人项目读取、进度归一化与可见范围裁剪', () => {
  const today: LocalDate = '2026-12-09'; // 周三

  it('正确计算计数、高精度计量、计时（秒转分钟）及未达标不四舍五入为 100%', () => {
    const countProj = makeProject({
      id: 'p-count',
      name: '深蹲',
      unit: '个',
      ruleVersions: [{ effectiveFrom: '2026-12-01', rule: { kind: 'daily', timesPerDay: 3 } }],
    });
    const rCount = computeProjectSnapshot({
      project: countProj,
      date: today,
      weekStart: 1,
      dailyCounts: new Map([[today, 2]]),
    });
    expect(rCount.ok).toBe(true);
    if (rCount.ok) {
      expect(rCount.kind).toBe('count');
      expect(rCount.snapshot).toEqual({
        date: today,
        percent: 67,
        detail: { value: 2, target: 3, unit: '个' },
      });
    }

    // 1999 / 2000 不可四舍五入成 100%，至多 99%
    const waterProj = makeProject({
      id: 'p-water',
      name: '喝水',
      unit: '毫升',
      ruleVersions: [
        {
          effectiveFrom: '2026-12-01',
          rule: { kind: 'daily', timesPerDay: 2000, measure: { mode: 'amount', precision: 0, quick: 250 } },
        },
      ],
    });
    const rAlmost = computeProjectSnapshot({
      project: waterProj,
      date: today,
      weekStart: 1,
      dailyCounts: new Map([[today, 1999]]),
    });
    expect(rAlmost.ok).toBe(true);
    if (rAlmost.ok) {
      expect(rAlmost.snapshot.percent).toBe(99);
      expect(rAlmost.snapshot.detail).toEqual({ value: 1999, target: 2000, unit: '毫升' });
    }

    const rDone = computeProjectSnapshot({
      project: waterProj,
      date: today,
      weekStart: 1,
      dailyCounts: new Map([[today, 2250]]),
    });
    expect(rDone.ok).toBe(true);
    if (rDone.ok) {
      expect(rDone.snapshot.percent).toBe(100);
      expect(rDone.snapshot.detail).toEqual({ value: 2250, target: 2000, unit: '毫升' });
    }

    // 一位小数计量（例如跑步 2.5 / 5 公里）
    const runProj = makeProject({
      id: 'p-run',
      name: '跑步',
      unit: '公里',
      ruleVersions: [
        {
          effectiveFrom: '2026-12-01',
          rule: { kind: 'daily', timesPerDay: 50, measure: { mode: 'amount', precision: 1 } },
        },
      ],
    });
    const rRun = computeProjectSnapshot({
      project: runProj,
      date: today,
      weekStart: 1,
      dailyCounts: new Map([[today, 25]]),
    });
    expect(rRun.ok).toBe(true);
    if (rRun.ok) {
      expect(rRun.kind).toBe('amount');
      expect(rRun.snapshot).toEqual({
        date: today,
        percent: 50,
        detail: { value: 2.5, target: 5, unit: '公里' },
      });
    }

    // 计时项目（秒 -> 分钟）
    const readProj = makeProject({
      id: 'p-read',
      name: '专注阅读',
      unit: '分钟',
      ruleVersions: [
        {
          effectiveFrom: '2026-12-01',
          rule: { kind: 'daily', timesPerDay: 1500, measure: { mode: 'duration', precision: 0 } },
        },
      ],
    });
    const rRead = computeProjectSnapshot({
      project: readProj,
      date: today,
      weekStart: 1,
      dailyCounts: new Map([[today, 600]]),
    });
    expect(rRead.ok).toBe(true);
    if (rRead.ok) {
      expect(rRead.kind).toBe('seconds');
      expect(rRead.snapshot).toEqual({
        date: today,
        percent: 40,
        detail: { value: 10, target: 25, unit: '分钟' },
      });
    }
  });

  it('正确计算周期型项目进度（weeklyDays / weeklyTimes / monthlyDays / monthlyTimes）并过滤未来日期', () => {
    const weeklyDaysProj = makeProject({
      id: 'p-wd',
      name: '运动',
      unit: '次',
      ruleVersions: [{ effectiveFrom: '2026-12-01', rule: { kind: 'weeklyDays', days: 3, timesPerDay: 1 } }],
    });
    const rWd = computeProjectSnapshot({
      project: weeklyDaysProj,
      date: today, // 2026-12-09 周三
      weekStart: 1,
      dailyCounts: new Map<LocalDate, number>([
        ['2026-12-07', 1],
        ['2026-12-08', 1],
        ['2026-12-10', 1], // 未来日期应被忽略
      ]),
    });
    expect(rWd.ok).toBe(true);
    if (rWd.ok) {
      expect(rWd.snapshot).toEqual({
        date: today,
        percent: 67,
        detail: { value: 2, target: 3, unit: '天' },
      });
    }

    const monthlyTimesMeasureProj = makeProject({
      id: 'p-mt',
      name: '月跑量',
      unit: '公里',
      ruleVersions: [
        {
          effectiveFrom: '2026-12-01',
          rule: { kind: 'monthlyTimes', times: 1000, measure: { mode: 'amount', precision: 1 } },
        },
      ],
    });
    const rMt = computeProjectSnapshot({
      project: monthlyTimesMeasureProj,
      date: today,
      weekStart: 1,
      dailyCounts: new Map<LocalDate, number>([
        ['2026-12-01', 250],
        ['2026-12-09', 250],
      ]),
    });
    expect(rMt.ok).toBe(true);
    if (rMt.ok) {
      expect(rMt.snapshot).toEqual({
        date: today,
        percent: 50,
        detail: { value: 50, target: 100, unit: '公里' },
      });
    }

    // 回归：带 duration 或小数 amount 计量的 weeklyDays / monthlyDays，unit='days' 时按天计，绝不能套用秒转分钟或小数转换
    const weeklyDaysDurationProj = makeProject({
      id: 'p-wd-dur',
      name: '每周阅读三天',
      unit: '分钟',
      ruleVersions: [
        {
          effectiveFrom: '2026-12-01',
          rule: { kind: 'weeklyDays', days: 3, timesPerDay: 1800, measure: { mode: 'duration', precision: 0 } },
        },
      ],
    });
    const rWdDur = computeProjectSnapshot({
      project: weeklyDaysDurationProj,
      date: today,
      weekStart: 1,
      dailyCounts: new Map<LocalDate, number>([
        ['2026-12-07', 1800], // 达标 1 天
        ['2026-12-08', 600], // 未满 30 分钟，不算完成日
        ['2026-12-09', 2000], // 达标第 2 天
      ]),
    });
    expect(rWdDur.ok).toBe(true);
    if (rWdDur.ok) {
      expect(rWdDur.kind).toBe('seconds');
      expect(rWdDur.snapshot).toEqual({
        date: today,
        percent: 67,
        detail: { value: 2, target: 3, unit: '天' },
      });
    }

    const monthlyDaysAmountProj = makeProject({
      id: 'p-md-amt',
      name: '每月跑步十天',
      unit: '公里',
      ruleVersions: [
        {
          effectiveFrom: '2026-12-01',
          rule: { kind: 'monthlyDays', days: 10, timesPerDay: 350, measure: { mode: 'amount', precision: 2 } },
        },
      ],
    });
    const rMdAmt = computeProjectSnapshot({
      project: monthlyDaysAmountProj,
      date: today,
      weekStart: 1,
      dailyCounts: new Map<LocalDate, number>([
        ['2026-12-02', 350],
        ['2026-12-05', 400],
        ['2026-12-09', 500],
      ]),
    });
    expect(rMdAmt.ok).toBe(true);
    if (rMdAmt.ok) {
      expect(rMdAmt.kind).toBe('amount');
      expect(rMdAmt.snapshot).toEqual({
        date: today,
        percent: 30,
        detail: { value: 3, target: 10, unit: '天' },
      });
    }
  });

  it('拦截健康关联、暂停、毕业、名称与单位长度异常，并在本机预览保留 detail', () => {
    const entities: ProjectEntity[] = [
      makeProject({ id: 'p-ok', name: '喝水', unit: '毫升' }),
      makeProject({ id: 'p-health', name: '健康喝水', unit: '毫升' }),
      makeProject({ id: 'p-paused', name: '暂停项目', status: 'paused' }),
      makeProject({ id: 'p-grad', name: '毕业项目', status: 'graduated', graduatedOn: '2026-12-05' }),
      makeProject({ id: 'p-long-unit', name: '长单位', unit: '这个单位实在太长了绝对超过了二十个字符限制' }),
      makeProject({ id: 'p-long-name', name: '超长名字'.repeat(20), unit: '次' }),
    ];

    const choices = listNestChoices({
      entities,
      healthProjectId: 'p-health',
      today,
      weekStart: 1,
      readDailyCounts: () => new Map([[today, 1]]),
    });

    const okChoice = choices.find((c) => c.id === 'p-ok')!;
    expect(okChoice.unavailable).toBeUndefined();
    expect(okChoice.progress?.detail).toEqual({ value: 1, target: 1, unit: '毫升' });

    expect(choices.find((c) => c.id === 'p-health')?.unavailable).toContain('健康');
    expect(choices.find((c) => c.id === 'p-health')?.progress).toBeUndefined();
    expect(choices.find((c) => c.id === 'p-paused')?.unavailable).toContain('暂停');
    expect(choices.find((c) => c.id === 'p-grad')?.unavailable).toContain('毕业');
    expect(choices.find((c) => c.id === 'p-long-unit')?.unavailable).toContain('20');
    expect(choices.find((c) => c.id === 'p-long-name')?.unavailable).toContain('60');

    const fullSnap = okChoice.progress!;
    expect(stripSnapshotForVisibility(fullSnap, 'detail')).toEqual(fullSnap);
    expect(stripSnapshotForVisibility(fullSnap, 'percent')).toEqual({ date: today, percent: 100 });
    expect(stripSnapshotForVisibility(fullSnap, 'private')).toEqual({ date: today, percent: 100 });
  });
});
