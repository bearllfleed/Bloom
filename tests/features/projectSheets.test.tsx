import { act } from 'react';
import { createRoot } from 'test-renderer';
import { ScheduleSheet } from '@/features/project/ScheduleSheet';
import { FrequencySheet } from '@/features/project/FrequencySheet';
import { ReminderSheet } from '@/features/project/ReminderSheet';

jest.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1 },
  View: 'View',
  Pressable: 'Pressable',
  TextInput: 'TextInput',
}));
jest.mock('@/features/project/ProjectSheet', () => ({
  ProjectSheet: 'Sheet',
  SheetHero: 'Hero',
  SheetChoice: 'Choice',
}));
jest.mock('@/ui/theme/ThemeProvider', () => ({ useTheme: () => ({ colors: {} }) }));
jest.mock('@/ui/components/MonthPicker', () => ({ MonthPicker: 'Calendar' }));
jest.mock('@/ui/components/UnderlineTabs', () => ({ UnderlineTabs: 'Tabs' }));
jest.mock('@/ui/components/AppText', () => ({ AppText: 'Text' }));
jest.mock('@/ui/components/CandySwitch', () => ({ CandySwitch: 'Switch' }));
jest.mock('@/ui/components/DisclosureIcon', () => ({ DisclosureIcon: 'Disclosure' }));
jest.mock('@/ui/components/SwipeToDelete', () => ({ SwipeToDelete: 'Swipe' }));
jest.mock('@/ui/icons/Icon', () => ({ Icon: 'Icon' }));
jest.mock('@/ui/windowJournal/PoppyMark', () => ({ PoppyMark: 'Flower' }));
jest.mock('@/ui/windowJournal/SketchPrimitives', () => ({
  SketchRadio: 'Radio',
  SketchDayCircle: 'Day',
  SketchStepper: 'Stepper',
  SketchChip: 'Chip',
  SketchInputBox: 'Input',
}));
jest.mock('@/platform/haptics', () => ({ haptics: { selection: jest.fn() } }));
jest.mock('@/platform/sound', () => ({ playSound: jest.fn() }));
jest.mock('@/platform/notifications', () => ({ notifications: {} }));
jest.mock('@/platform/kv', () => ({ kv: { getString: jest.fn() } }));
jest.mock('@/stores/overlayQueue', () => ({ overlay: { toast: jest.fn() } }));

let root: ReturnType<typeof createRoot>;
const nodes = (type: string) => root.container.queryAll((n) => n.type === type);
const first = (type: string) => nodes(type)[0]!.props;
const today = '2026-12-21';
const onDone = jest.fn();
const base = { today, weekStart: 1 as const, earliestRecord: null, onDone };
const value = { startDate: today, endDate: null, durationPreset: 'forever' as const };
beforeEach(() => {
  root = createRoot();
  onDone.mockClear();
});
afterEach(async () => {
  await act(async () => root.unmount());
});

test('坚持周期独立选择，21 天包含首尾两天', async () => {
  await act(async () => root.render(<ScheduleSheet {...base} focus="duration" value={value} />));
  expect(nodes('Calendar')).toHaveLength(0);
  await act(async () =>
    nodes('Choice')
      .find((n) => n.props.label === '21 天')!
      .props.onPress(),
  );
  expect(first('Hero').value).toBe('21');
  first('Sheet').onDone();
  expect(onDone).toHaveBeenCalledWith({ ...value, endDate: '2027-01-10', durationPreset: 'd21' });
});

test('更改开始日期时重算预设周期，不能越过最早记录', async () => {
  await act(async () =>
    root.render(
      <ScheduleSheet
        {...base}
        earliestRecord={today}
        focus="start"
        value={{ ...value, durationPreset: 'd21', endDate: '2027-01-10' }}
      />,
    ),
  );
  expect(first('Calendar').max).toBe(today);
  await act(async () => first('Calendar').onDisabledPress('2026-12-23'));
  expect(first('Calendar').value).toBe(today);
  await act(async () => first('Calendar').onChange('2026-12-20'));
  first('Sheet').onDone();
  expect(onDone).toHaveBeenCalledWith({ startDate: '2026-12-20', endDate: '2027-01-09', durationPreset: 'd21' });
});

test('开始日期晚于自定义截止日时，可直接修正截止日期', async () => {
  await act(async () =>
    root.render(
      <ScheduleSheet {...base} focus="start" value={{ ...value, durationPreset: 'custom', endDate: '2026-12-22' }} />,
    ),
  );
  await act(async () => first('Calendar').onChange('2026-12-24'));
  expect(first('Sheet').disabled).toBe(true);
  expect(nodes('Calendar')[1]!.props.min).toBe('2026-12-24');
  await act(async () => nodes('Calendar')[1]!.props.onChange('2027-01-01'));
  expect(first('Sheet').disabled).toBe(false);
  first('Sheet').onDone();
  expect(onDone).toHaveBeenCalledWith({ startDate: '2026-12-24', endDate: '2027-01-01', durationPreset: 'custom' });
});

test('每周选中任务日对应小花，切换累计后不再显示固定日标记', async () => {
  await act(async () =>
    root.render(
      <FrequencySheet
        rule={{ kind: 'weekdays', weekdays: [1, 3, 5], timesPerDay: 1 }}
        unit="次"
        weekStart={1}
        onDone={onDone}
      />,
    ),
  );
  expect(nodes('Flower')).toHaveLength(3);
  await act(async () =>
    nodes('Radio')
      .find((n) => n.props.label === '累计次数')!
      .props.onPress(),
  );
  expect(nodes('Flower')).toHaveLength(0);
  await act(async () => first('Stepper').onChange(8));
  first('Sheet').onDone();
  expect(onDone).toHaveBeenCalledWith({ kind: 'weeklyTimes', times: 8 }, '次');
});

test('提醒时间只预览已开启项，保留多时段设置', async () => {
  const reminders = [
    { time: '07:00', enabled: true },
    { time: '15:30', enabled: true },
  ];
  await act(async () =>
    root.render(
      <ReminderSheet
        rule={{ kind: 'weekdays', weekdays: [1, 3, 5], timesPerDay: 1 }}
        reminders={reminders}
        skipDone
        skipPeriodMet
        onDone={onDone}
        onOpenCheck={jest.fn()}
      />,
    ),
  );
  expect(first('Hero').value).toBe('07:00');
  await act(async () => first('Switch').onValueChange(false));
  expect(first('Hero').value).toBe('15:30');
  first('Sheet').onDone();
  expect(onDone).toHaveBeenCalledWith(
    expect.objectContaining({ reminders: [{ time: '07:00', enabled: false }, reminders[1]] }),
  );
});
