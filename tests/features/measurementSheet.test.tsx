import { act } from 'react';
import { createRoot } from 'test-renderer';

import { templateById } from '@/copy/templates';
import { applyTemplate, defaultDraft, switchRecordMode } from '@/features/project/draft';
import { MeasurementSheet } from '@/features/project/MeasurementSheet';

jest.mock('react-native', () => ({
  Image: 'Image',
  Pressable: 'Pressable',
  TextInput: 'TextInput',
  View: 'View',
  StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1 },
  useWindowDimensions: () => ({ width: 390, height: 844 }),
}));
jest.mock('@/platform/feedback', () => ({ feedback: { select: jest.fn() } }));
jest.mock('@/platform/haptics', () => ({ haptics: { selection: jest.fn() } }));
jest.mock('@/ui/theme/ThemeProvider', () => ({ useTheme: () => ({ colors: {} }) }));
jest.mock('@/ui/components/AppText', () => ({ AppText: 'AppText' }));
jest.mock('@/ui/components/Collapsible', () => ({ Collapsible: 'Collapsible' }));
jest.mock('@/ui/components/DisclosureIcon', () => ({ DisclosureIcon: 'DisclosureIcon' }));
jest.mock('@/ui/components/KeyboardForm', () => ({ KeyboardScrollView: 'ScrollView' }));
jest.mock('@/ui/components/UnderlineTabs', () => ({ UnderlineTabs: 'PrecisionTabs' }));
jest.mock('@/features/project/FormGlass', () => ({ FormTabs: 'Tabs', FormAction: 'Button' }));
jest.mock('@/ui/icons/Icon', () => ({ Icon: 'Icon' }));
jest.mock('@/ui/windowJournal/NavIcons', () => ({ JournalIcon: 'JournalIcon' }));
jest.mock('@/ui/windowJournal/PencilLine', () => ({ PencilLine: 'PencilLine' }));
jest.mock('@/ui/windowJournal/SpotIllustration', () => ({ SpotIllustration: 'SpotIllustration' }));
jest.mock('@/ui/windowJournal/SketchPrimitives', () => ({
  SketchButton: 'Button',
  SketchChip: 'Chip',
  SketchDayCircle: 'Day',
  SketchInputBox: 'InputBox',
  useSketchPalette: () => ({}),
}));

describe.each(['amount', 'duration'] as const)('%s 目标编辑', (mode) => {
  test.each([
    ['day', 'weekdays'],
    ['week', 'weeklyTimes'],
    ['month', 'monthlyTimes'],
  ])('%s 保留自定义目标、任务日和单位', async (period, kind) => {
    const root = createRoot();
    const save = jest.fn();
    const duration = mode === 'duration';
    const draft = {
      ...defaultDraft('2026-12-21'),
      unit: duration ? '分钟' : '毫升',
      rule: {
        kind: 'daily' as const,
        timesPerDay: duration ? 1800 : 2000,
        measure: { mode, precision: 0 as const, quick: duration ? undefined : 250 },
      },
    };
    await act(async () => root.render(<MeasurementSheet draft={draft} locked={false} save={save} />));
    const get = (type: string, label?: string) =>
      root.container.queryAll((n) => n.type === type && (!label || n.props.accessibilityLabel === label))[0]!.props;
    await act(async () => {
      if (duration) get('Pressable', '45分').onPress();
      else get('TextInput', '每天目标').onChangeText('60000');
      get('Pressable', '工作日').onPress();
    });
    await act(async () => get('Tabs').onChange(period));
    expect(get('TextInput').value).toBe(duration ? '45' : '60,000');
    if (duration) {
      const preset = period === 'week' ? '210分' : period === 'month' ? '900分' : '30分';
      expect(get('Pressable', preset).accessibilityState.selected).toBe(false);
    } else {
      await act(async () => get('TextInput').onFocus());
      expect(get('TextInput').value).toBe('60000');
      await act(async () => get('TextInput').onBlur());
      expect(get('TextInput').value).toBe('60,000');
    }
    expect(get('Button').disabled).toBe(false);
    await act(async () => get('Button').onPress());
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        unit: draft.unit,
        rule: {
          kind,
          weekdays: [1, 2, 3, 4, 5],
          [period === 'day' ? 'timesPerDay' : 'times']: duration ? 2700 : 60000,
          measure: draft.rule.measure,
        },
      }),
    );
    await act(async () => root.unmount());
  });
});

test.each(['amount', 'duration'] as const)('跑步切换到 %s 保留跑鞋和周一三五', async (mode) => {
  const root = createRoot();
  const save = jest.fn();
  const draft = switchRecordMode(applyTemplate(defaultDraft('2026-12-21'), templateById('run')!), mode);
  expect(draft.unit).toBe(mode === 'amount' ? '公里' : '分钟');
  await act(async () => root.render(<MeasurementSheet draft={draft} locked={false} save={save} />));
  expect(root.container.queryAll((n) => n.type === 'SpotIllustration')[0]?.props.iconId).toBe('sport/sneaker');
  expect(root.container.queryAll((n) => n.type === 'Day' && n.props.active).map((n) => n.props.label)).toEqual([
    '一',
    '三',
    '五',
  ]);
  await act(async () => root.container.queryAll((n) => n.type === 'Button')[0]!.props.onPress());
  expect(save).toHaveBeenCalledWith(
    expect.objectContaining({
      rule: expect.objectContaining({
        kind: 'weekdays',
        weekdays: [1, 3, 5],
        timesPerDay: mode === 'amount' ? 3 : 1800,
      }),
    }),
  );
  await act(async () => root.unmount());
});

test.each(['weeklyTimes', 'monthlyTimes'] as const)('%s 在切换记录方式时保留周期和任务日', (kind) => {
  const draft = applyTemplate(defaultDraft('2026-12-21'), templateById('run')!);
  draft.rule = { kind, times: 3, weekdays: [1, 3, 5] };
  const amount = switchRecordMode(draft, 'amount');
  const duration = switchRecordMode(amount, 'duration');
  for (const next of [amount, duration, switchRecordMode(duration, 'count')]) {
    expect(next.rule).toMatchObject({ kind, weekdays: [1, 3, 5] });
  }
});
