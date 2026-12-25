import {
  achievementById,
  achievementConditionOf,
  achievementNameOf,
  SERIES,
  TIER_LABEL,
} from '@/domain/achievement/catalog';
import { badgeDisplayName, badgeProgressLabel, METRIC_UNIT, metricUnitOf } from '@/domain/achievement/presentation';
import {
  formatMonthDay,
  formatMonthDayWeekday,
  formatWidgetMonthTitle,
  formatYearMonth,
  weekdayChar,
  weekdayHeaderChars,
  weekdayLabel,
} from '@/domain/date/format';
import {
  describeDuration,
  describeMonthDates,
  describeRule,
  describeWeekdays,
  DURATION_PRESETS,
  durationLabel,
  formatEnglishOrdinal,
  formatUnit,
} from '@/domain/project/describe';
import { projectSlotLabel, projectSlots } from '@/domain/project/options';
import { planReminders } from '@/domain/reminder/schedule';
import { annualShareText } from '@/domain/stats/annualReview';
import { setCurrentLocale } from '@/i18n';
import { splitTextGroups } from '@/ui/components/splitTextGroups';
import { resolveDisplayFontFamily, resolveFormFontFamily, resolveTypeStyle } from '@/ui/tokens/typography';

describe('M1: domain formatting, typography, and split-text across locales', () => {
  afterEach(() => {
    setCurrentLocale('zh-Hans');
  });

  it('formats dates and weekdays cleanly across zh-Hans, zh-Hant, and en', () => {
    expect(formatMonthDay('2026-11-22', 'zh-Hans')).toBe('11月22日');
    expect(formatMonthDay('2026-11-22', 'en')).toBe('Nov 22');
    expect(weekdayLabel('2026-11-22', 'zh-Hans')).toBe('周日');
    expect(weekdayLabel('2026-11-22', 'zh-Hant')).toBe('週日');
    expect(weekdayLabel('2026-11-22', 'en')).toBe('Sun');
    expect(formatMonthDayWeekday('2026-11-22', 'en')).toBe('Sun, Nov 22');
    expect(formatYearMonth('2026-11-22', 'en')).toBe('Nov 2026');
    expect(formatWidgetMonthTitle('2026-12-23', 'zh-Hans')).toBe('12月 · 2026');
    expect(formatWidgetMonthTitle('2026-12-23', 'en')).toBe('Dec 2026');
    expect(weekdayChar(1, 'en')).toBe('M');
    expect(weekdayHeaderChars(1, 'en')).toEqual(['M', 'T', 'W', 'T', 'F', 'S', 'S']);
    expect(weekdayHeaderChars(7, 'zh-Hans')).toEqual(['日', '一', '二', '三', '四', '五', '六']);
  });

  it('formats English ordinals, units, frequency rules, and duration presets accurately', () => {
    expect(formatEnglishOrdinal(1)).toBe('1st');
    expect(formatEnglishOrdinal(2)).toBe('2nd');
    expect(formatEnglishOrdinal(3)).toBe('3rd');
    expect(formatEnglishOrdinal(4)).toBe('4th');
    expect(formatEnglishOrdinal(11)).toBe('11th');
    expect(formatEnglishOrdinal(12)).toBe('12th');
    expect(formatEnglishOrdinal(13)).toBe('13th');
    expect(formatEnglishOrdinal(21)).toBe('21st');
    expect(formatEnglishOrdinal(31)).toBe('31st');

    expect(formatUnit('次', 1, 'en')).toBe('time');
    expect(formatUnit('次', 3, 'en')).toBe('times');
    expect(formatUnit('cups', 2, 'en')).toBe('cups');

    expect(describeWeekdays([1, 3, 5], 'en')).toBe('Mon, Wed, Fri');
    expect(describeMonthDates([1, 15, 22], 'en')).toBe('1st, 15th, 22nd');
    expect(describeRule({ kind: 'daily', timesPerDay: 1 }, '次', 'en')).toBe('Once a day');
    expect(describeRule({ kind: 'daily', timesPerDay: 3 }, '次', 'en')).toBe('3 times a day');
    expect(describeRule({ kind: 'weeklyDays', days: 1, timesPerDay: 1 }, '次', 'en')).toBe(
      'Any 1 day/week · Once a day',
    );
    expect(describeRule({ kind: 'weeklyDays', days: 3, timesPerDay: 2 }, 'cups', 'en')).toBe(
      'Any 3 days/week · 2 cups a day',
    );
    expect(describeRule({ kind: 'monthDates', dates: [1, 15], timesPerDay: 1 }, '次', 'en')).toBe(
      '1st, 15th monthly · Once a day',
    );
    expect(describeDuration('2026-11-22', null, 'en')).toBe('From Nov 22 · Ongoing');
    expect(describeDuration('2026-11-22', '2026-12-12', 'en')).toBe('Nov 22 – Dec 12 · 21 days');
    expect(durationLabel('d7', '2026-11-22', '2026-11-28', 'en')).toBe('7 days');

    setCurrentLocale('en');
    expect(DURATION_PRESETS.find((p) => p.id === 'forever')?.label).toBe('Ongoing');
    expect(projectSlotLabel('morning', 'en')).toBe('Morning');
    expect(projectSlots[1].label).toBe('Morning');
  });

  it('localizes achievements, reminder notices, and annual share text', () => {
    expect(achievementNameOf('A01', 'zh-Hans')).toBe('迈出起点');
    expect(achievementNameOf('A01', 'zh-Hant')).toBe('邁出起點');
    expect(achievementNameOf('A01', 'en')).toBe('First Step');
    expect(achievementConditionOf('A01', 'en')).toBe('Create your first habit');

    setCurrentLocale('en');
    const a01 = achievementById('A01')!;
    expect(a01.name).toBe('First Step');
    expect(TIER_LABEL.bud).toBe('Starter');
    expect(SERIES[0].name).toBe('First Steps');
    expect(badgeDisplayName({ name: 'Hidden', hidden: true }, false, 'en')).toBe('Mystery Badge');
    expect(metricUnitOf('bestDayStreak', 1, 'en')).toBe('day');
    expect(metricUnitOf('bestDayStreak', 7, 'en')).toBe('days');
    expect(METRIC_UNIT.bestDayStreak).toBe('days');
    expect(badgeProgressLabel({ hidden: false, metric: 'bestDayStreak', threshold: 10 }, 4, false, 'en')).toBe(
      '4/10 days',
    );

    const plan = planReminders({
      nowDate: '2026-11-22',
      nowMinutes: 600,
      logicalToday: '2026-11-22',
      projects: [
        {
          snapshot: {
            id: 'p1',
            status: 'active',
            startDate: '2026-11-01',
            endDate: null,
            graduatedOn: null,
            pauses: [],
            ruleVersions: [{ effectiveFrom: '2026-11-01', rule: { kind: 'daily', timesPerDay: 1 } }],
          },
          name: 'Read',
          reminders: [{ id: 'r1', time: '20:00', enabled: true }],
          skipDone: true,
          skipPeriodMet: true,
        },
      ],
      counts: new Map(),
      settings: { weekStart: 1 },
      evening: { enabled: true, time: '21:00' },
      horizonDays: 1,
      locale: 'en',
    });
    expect(plan.notices[0].body).toBe('Time for "Read"');
    expect(plan.notices[1].title).toBe('Evening Summary');
    expect(plan.notices[1].body).toBe('1 habit waiting for you: Read');
    expect(annualShareText(2026, 40, 12, 'en')).toContain('Sunsprig Year in Review');
  });

  it('resolves locale-specific serif fonts and splits English text by word groups', () => {
    expect(resolveDisplayFontFamily('en', true)).toBe('Lora_600SemiBold');
    expect(resolveFormFontFamily('en', true)).toBe('Lora_400Regular');
    expect(resolveTypeStyle('title1', true, 'en')).toMatchObject({
      fontFamily: 'Lora_600SemiBold',
      letterSpacing: 0,
    });
    expect(resolveTypeStyle('brand', true, 'en').letterSpacing).toBe(0.5);

    const enGroups = splitTextGroups('Welcome to Sunsprig');
    expect(enGroups.map((g) => g.chars.join(''))).toEqual(['Welcome ', 'to ', 'Sunsprig']);
    const zhGroups = splitTextGroups('欢迎使用日芽');
    expect(zhGroups.map((g) => g.chars.join(''))).toEqual(['欢', '迎', '使', '用', '日', '芽']);
  });
});
