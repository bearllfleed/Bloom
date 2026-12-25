import type { ProjectEntity } from '@/domain/types';
import { buildWidgetDays, buildWidgetStrings } from '@/services/widgetSnapshot';

function makeProject(overrides: Partial<ProjectEntity> = {}): ProjectEntity {
  return {
    id: 'p1',
    name: 'Read',
    iconId: 'study/book',
    colorId: 'lemon',
    motto: '',
    unit: '次',
    startDate: '2026-12-01',
    endDate: null,
    durationPreset: 'forever',
    status: 'active',
    graduatedOn: null,
    graduationSeen: false,
    noteEnabled: false,
    remindSkipDone: true,
    remindSkipPeriodMet: true,
    sortOrder: 0,
    previousProjectId: null,
    deletedAt: null,
    createdAt: 0,
    updatedAt: 0,
    ruleVersions: [{ effectiveFrom: '2026-12-01', rule: { kind: 'daily', timesPerDay: 2 } }],
    pauses: [],
    reminders: [],
    ...overrides,
  };
}

describe('widget snapshot localization', () => {
  it('generates localized days, month titles, weekdays, units, and strings for zh-Hans, zh-Hant, and en', () => {
    const now = new Date('2026-12-23T09:00:00+08:00').getTime();
    const source = {
      items: [{ project: makeProject(), counts: new Map([['2026-12-23', 1]]) }],
      overview: () => ({ planned: 1, completed: 0, extra: 0 }),
      health: () => false,
      art: () => 'book',
    };

    const enDays = buildWidgetDays(source, now, 0, 1, 0, 'en');
    expect(enDays[0].title).toBe('Dec 23');
    expect(enDays[0].monthTitle).toBe('Dec 2026');
    expect(enDays[0].weekday).toBe('Wed');
    expect(enDays[0].weekdays).toEqual(['M', 'T', 'W', 'T', 'F', 'S', 'S']);
    expect(enDays[0].items[0].unit).toBe('times');

    const zhHantDays = buildWidgetDays(source, now, 0, 7, 0, 'zh-Hant');
    expect(zhHantDays[0].monthTitle).toBe('12月 · 2026');
    expect(zhHantDays[0].weekday).toBe('週三');
    expect(zhHantDays[0].weekdays).toEqual(['日', '一', '二', '三', '四', '五', '六']);
    expect(zhHantDays[0].items[0].unit).toBe('次');

    const enStrings = buildWidgetStrings('en');
    expect(enStrings.checkIn).toBe('Check in');
    expect(enStrings.inlineSummary).toBe('Sunsprig · {{completed}}/{{planned}}');
    expect(enStrings.openToRefresh).toBe('Open Sunsprig to refresh');

    const zhStrings = buildWidgetStrings('zh-Hans');
    expect(zhStrings.checkIn).toBe('打卡');
    expect(zhStrings.todayHeader).toBe('今天的事');
  });
});
