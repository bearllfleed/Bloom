import { act, type ReactNode } from 'react';
import { createRoot } from 'test-renderer';

import type { ProjectEntity } from '@/domain/types';
import { closeActiveProjectSwipe, ProjectListCard } from '@/features/projects/ProjectListCard';
import type { ProjectSummary } from '@/services/queries';
import { colorSchemes } from '@/ui/tokens/colors';

const mockPush = jest.fn();
const mockPause = jest.fn();
const mockResume = jest.fn();
const mockDelete = jest.fn();
const mockSwipeInstances: { close: jest.Mock; reset: jest.Mock }[] = [];
let mockLastSwipeProps: Record<string, unknown>[] = [];

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
}));

jest.mock('react-native', () => {
  const { createElement } = require('react');
  return {
    Pressable: ({
      children,
      ...props
    }: {
      children?: ReactNode | ((state: { pressed: boolean }) => ReactNode);
    } & Record<string, unknown>) =>
      createElement('Pressable', props, typeof children === 'function' ? children({ pressed: false }) : children),
    StyleSheet: {
      create: (styles: unknown) => styles,
      hairlineWidth: 1,
    },
    View: 'View',
  };
});

jest.mock('react-native-gesture-handler/ReanimatedSwipeable', () => {
  const { createElement, useImperativeHandle } = require('react');
  return {
    __esModule: true,
    default: function MockSwipeable({
      ref,
      children,
      ...props
    }: {
      ref?: unknown;
      children?: ReactNode;
    } & Record<string, unknown>) {
      const methods = { close: jest.fn(), reset: jest.fn() };
      mockSwipeInstances.push(methods);
      mockLastSwipeProps.push(props);
      useImperativeHandle(ref as never, () => methods);
      const right =
        typeof props.renderRightActions === 'function'
          ? (props.renderRightActions as (...args: unknown[]) => ReactNode)({ value: 1 }, { value: -200 }, methods)
          : null;
      return createElement('Swipeable', props, children, right);
    },
  };
});

jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'AnimatedView' },
  useAnimatedReaction: jest.fn(),
  useAnimatedStyle: (fn: () => Record<string, unknown>) => fn(),
  useSharedValue: (value: unknown) => ({ value }),
}));

jest.mock('@/ui/theme/ThemeProvider', () => {
  const { colorSchemes: schemes } = require('@/ui/tokens/colors');
  return {
    useTheme: () => ({
      scheme: 'dark',
      colors: {
        ...schemes.dark,
        background: '#1C1C1E',
        sunken: '#353538',
        primary: '#A5BC98',
        onPrimary: '#1C211B',
        hairline: '#404043',
      },
    }),
  };
});

jest.mock('@/features/projects/projectActions', () => ({
  pauseProject: (...args: unknown[]) => mockPause(...args),
  resumeProject: (...args: unknown[]) => mockResume(...args),
  deleteProject: (...args: unknown[]) => mockDelete(...args),
}));

jest.mock('@/features/today/TodayCard', () => ({
  subtitleOf: () => '每天 1 次',
}));

jest.mock('@/platform/clock', () => ({
  clock: { today: () => '2026-12-23' },
}));

jest.mock('@/platform/feedback', () => ({
  feedback: { select: jest.fn() },
}));

jest.mock('@/ui/components/AppText', () => ({ AppText: 'AppText' }));
jest.mock('@/ui/icons/Icon', () => ({ Icon: 'Icon' }));
jest.mock('@/ui/windowJournal/SpotIllustration', () => ({ SpotIllustration: 'SpotIllustration' }));

function makeSummary(status: ProjectSummary['status']): ProjectSummary {
  const project: ProjectEntity = {
    id: 'p-' + status,
    name: '运动',
    iconId: 'dumbbell',
    colorId: 'sage',
    unit: '次',
    ruleJson: JSON.stringify({ kind: 'dailyTimes', times: 1 }),
    startDate: '2026-12-01',
    endDate: null,
    durationPreset: 'forever',
    status: status === 'notStarted' ? 'active' : status,
    pausedAt: null,
    graduatedOn: null,
    sortOrder: 0,
    motto: '',
    remindersJson: '[]',
    remindSkipDone: true,
    remindSkipPeriodMet: true,
    noteEnabled: false,
    optionsJson: '{}',
    createdAt: 0,
    updatedAt: 0,
    deletedAt: null,
  };
  return {
    project,
    status,
    ruleText: '每天 1 次',
    totalRecords: 0,
  } as unknown as ProjectSummary;
}

describe('ProjectListCard 左滑操作', () => {
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    jest.clearAllMocks();
    mockSwipeInstances.length = 0;
    mockLastSwipeProps = [];
    closeActiveProjectSwipe(true);
    root = createRoot();
  });

  afterEach(async () => {
    await act(async () => root.unmount());
  });

  test('进行中项目左滑显示编辑、暂停、删除三按钮，不再显示右侧更多按钮，且删除为实底红色', async () => {
    await act(async () => root.render(<ProjectListCard summary={makeSummary('active')} />));

    expect(root.container.queryAll((n) => n.props.accessibilityLabel === '管理运动')).toHaveLength(0);
    const editBtn = root.container.queryAll((n) => n.props.accessibilityLabel === '编辑')[0];
    const pauseBtn = root.container.queryAll((n) => n.props.accessibilityLabel === '暂停')[0];
    const deleteBtn = root.container.queryAll((n) => n.props.accessibilityLabel === '删除')[0];
    expect(editBtn).toBeDefined();
    expect(pauseBtn).toBeDefined();
    expect(deleteBtn).toBeDefined();

    const rawStyle = deleteBtn.props.style({ pressed: false });
    const flatStyle = Object.assign({}, ...(Array.isArray(rawStyle) ? rawStyle : [rawStyle]));
    expect(flatStyle.backgroundColor).toBe(colorSchemes.dark.dangerSolid);
    expect(flatStyle.backgroundColor).not.toBe(colorSchemes.dark.danger);

    await act(async () => pauseBtn.props.onPress());
    expect(mockPause).toHaveBeenCalledTimes(1);
    await act(async () => deleteBtn.props.onPress());
    expect(mockDelete).toHaveBeenCalledTimes(1);
  });

  test('已暂停项目显示编辑、继续、删除，外层背景保持不透明防透出', async () => {
    await act(async () => root.render(<ProjectListCard summary={makeSummary('paused')} />));
    expect(root.container.queryAll((n) => n.props.accessibilityLabel === '继续')).toHaveLength(1);
    expect(root.container.queryAll((n) => n.props.accessibilityLabel === '暂停')).toHaveLength(0);

    const mainRow = root.container.queryAll((n) => n.props.accessibilityHint === '向左滑动管理项目')[0];
    const rowStyle = Object.assign(
      {},
      ...(Array.isArray(mainRow.props.style) ? mainRow.props.style : [mainRow.props.style]),
    );
    expect(rowStyle.backgroundColor).toBe('#1C1C1E');
    expect(rowStyle.opacity).toBeUndefined();
  });

  test('closeActiveProjectSwipe(true) 可即时复位展开行', async () => {
    await act(async () => root.render(<ProjectListCard summary={makeSummary('active')} />));
    const swipeProps = mockLastSwipeProps[0];
    (swipeProps.onSwipeableWillOpen as () => void)();
    const first = mockSwipeInstances[0];
    closeActiveProjectSwipe(true);
    expect(first.reset).toHaveBeenCalledTimes(1);
  });
});
