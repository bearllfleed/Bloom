import { MoodEntry } from '@/features/mood/MoodEntry';
import { RecordDay } from '@/features/history/RecordList';
import { openRecordDetail } from '@/features/history/RecordDetailSheet';
import { act } from 'react';
import { createRoot } from 'test-renderer';

import { filterHistoryDays } from '@/app/history';
import { filterMoodEntries } from '@/features/mood/MoodJournal';
import { TodayHeader } from '@/features/today/TodayHeader';
import {
  COLLAPSIBLE_SCROLL_DISTANCE,
  COLLAPSIBLE_TITLE_COMPACT,
  COLLAPSIBLE_TITLE_EXPANDED,
  CollapsibleGlassHeader,
  computeCollapsibleHeaderMetrics,
} from '@/ui/components/CollapsibleGlassHeader';
import { ExpandableSearchTopBar } from '@/ui/components/ExpandableSearchTopBar';
import { WINDOW_SCENES, WINDOW_SCENE_THEMES, sceneCoverThemeOf } from '@/ui/windowJournal/assets';
import { WindowScene } from '@/ui/windowJournal/WindowScene';
import type { MoodEntity } from '@/domain/mood';
import type { ProjectEntity } from '@/domain/types';
import type { HistoryDay } from '@/services/queries';

let mockReducedMotion = false;
let mockReduceTransparency = false;
let mockScheme: 'light' | 'dark' = 'light';
const mockWithSpring = jest.fn((value: number, config?: unknown) => {
  void config;
  return value;
});
const mockWithTiming = jest.fn((value: number, config?: unknown) => {
  void config;
  return value;
});
const mockSelectFeedback = jest.fn();
const mockKeyboardDismiss = jest.fn();

jest.mock('expo-blur', () => ({
  BlurView: 'BlurView',
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), navigate: jest.fn() }),
}));

jest.mock('react-native', () => ({
  BackHandler: { addEventListener: () => ({ remove: jest.fn() }) },
  Image: 'Image',
  Keyboard: { dismiss: () => mockKeyboardDismiss() },
  Platform: { OS: 'ios' },
  Pressable: 'Pressable',
  SectionList: 'SectionList',
  StyleSheet: {
    create: (styles: unknown) => styles,
    absoluteFill: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
    hairlineWidth: 1,
  },
  TextInput: 'TextInput',
  View: 'View',
  useWindowDimensions: () => ({ width: 393, height: 852, fontScale: 1 }),
}));

jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'AnimatedView' },
  Easing: {
    quad: (t: number) => t,
    out: (fn: (t: number) => number) => fn,
  },
  Extrapolation: { CLAMP: 'clamp' },
  FadeIn: { duration: () => undefined },
  FadeOut: { duration: () => undefined },
  interpolate: (value: number, input: number[], output: number[]) => {
    if (value <= input[0]!) return output[0]!;
    if (value >= input[input.length - 1]!) return output[output.length - 1]!;
    for (let i = 0; i < input.length - 1; i++) {
      const a = input[i]!;
      const b = input[i + 1]!;
      if (value >= a && value <= b) {
        const ratio = b === a ? 0 : (value - a) / (b - a);
        return output[i]! + (output[i + 1]! - output[i]!) * ratio;
      }
    }
    return output[output.length - 1]!;
  },
  interpolateColor: (progress: number, _range: number[], colors: string[]) => (progress >= 1 ? colors[1]! : colors[0]!),
  useAnimatedStyle: (fn: () => Record<string, unknown>) => fn(),
  useSharedValue: (value: unknown) => ({ value }),
  withSpring: (value: number, config?: unknown) => mockWithSpring(value, config),
  withTiming: (value: number, config?: unknown) => mockWithTiming(value, config),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 59, bottom: 34, left: 0, right: 0 }),
}));

jest.mock('react-native-svg', () => ({
  __esModule: true,
  default: 'Svg',
  Circle: 'Circle',
  Defs: 'Defs',
  LinearGradient: 'LinearGradient',
  Path: 'Path',
  Rect: 'Rect',
  Stop: 'Stop',
}));

jest.mock('@/platform/feedback', () => ({
  feedback: { select: () => mockSelectFeedback() },
}));

jest.mock('@/platform/clock', () => ({
  clock: { today: () => '2026-12-19', now: () => Date.parse('2026-12-19T12:00:00+08:00') },
}));
jest.mock('@/platform/media', () => ({ media: { thumbUri: (f: string) => f } }));
jest.mock('@/services/moodService', () => ({ moodService: { list: () => [], hasForDate: () => false } }));
jest.mock('@/services/queries', () => ({
  getHistoryMonth: () => [],
  getHistoryMonths: () => [],
  listProjects: () => [],
}));
jest.mock('@/features/common/useLiveQuery', () => ({ useLiveQuery: () => [] }));
jest.mock('@/features/history/RecordDetailSheet', () => ({ openRecordDetail: jest.fn() }));
jest.mock('@/features/history/recordActions', () => ({
  deleteRecordWithUndo: jest.fn(),
  recordSummary: () => '',
  recordTimeLabel: () => '',
}));
jest.mock('@/features/mood/MoodFace', () => ({ MoodFaceIcon: 'MoodFaceIcon' }));
jest.mock('@/features/mood/MoodReview', () => ({ MoodReview: 'MoodReview' }));

jest.mock('@/ui/components/AppText', () => ({ AppText: 'AppText' }));
jest.mock('@/ui/components/Chip', () => ({ Chip: 'Chip' }));
jest.mock('@/ui/components/DotPaper', () => ({ DotPaper: 'DotPaper' }));
jest.mock('@/ui/components/EmptyState', () => ({ EmptyState: 'EmptyState' }));
jest.mock('@/ui/components/FadingHorizontalScroll', () => ({ FadingHorizontalScroll: 'FadingHorizontalScroll' }));
jest.mock('@/ui/components/ProjectBadge', () => ({ ProjectBadge: 'ProjectBadge' }));
jest.mock('@/ui/components/SegmentedControl', () => ({ SegmentedControl: 'SegmentedControl' }));
jest.mock('@/ui/components/SwipeToDelete', () => ({ SwipeToDelete: 'SwipeToDelete' }));
jest.mock('@/ui/components/TopBar', () => ({ RoundIconButton: 'RoundIconButton', TopBar: 'TopBar' }));
jest.mock('@/ui/icons/Icon', () => ({ Icon: 'Icon' }));
jest.mock('@/ui/motion/ContentTransition', () => ({ ContentTransition: 'ContentTransition' }));
jest.mock('@/ui/motion', () => ({
  useMotionReduced: () => mockReducedMotion,
  springs: { press: { damping: 20, stiffness: 420, mass: 0.6 } },
  timing: { reduced: { duration: 160 } },
}));
jest.mock('@/ui/theme/ThemeProvider', () => ({
  useTheme: () => ({
    scheme: mockScheme,
    colors: {
      background: mockScheme === 'dark' ? '#15282B' : '#FFFAF0',
      hairline: mockScheme === 'dark' ? '#395056' : '#E9E0CD',
      text: mockScheme === 'dark' ? '#FFF2D5' : '#352D26',
      textSecondary: mockScheme === 'dark' ? '#C6CAB6' : '#756857',
      textMuted: '#8E806E',
      primary: mockScheme === 'dark' ? '#F6CF87' : '#405B3F',
      petal: '#D96127',
    },
  }),
}));
jest.mock('@/ui/windowJournal/GlassSurface', () => ({
  GlassSurface: 'GlassSurface',
  GlassGroup: 'GlassGroup',
  useReduceTransparency: () => mockReduceTransparency,
}));
jest.mock('@/ui/windowJournal/NavIcons', () => ({ JournalIcon: 'JournalIcon' }));
jest.mock('@/ui/windowJournal/PoppyMark', () => ({ PoppyMark: 'PoppyMark' }));
jest.mock('@/ui/windowJournal/SpotIllustration', () => ({ SpotIllustration: 'SpotIllustration' }));

let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  jest.clearAllMocks();
  mockReducedMotion = false;
  mockReduceTransparency = false;
  mockScheme = 'light';
  root = createRoot();
});

afterEach(async () => {
  await act(async () => root.unmount());
});

describe('方案 3 & 4：可收缩毛玻璃吸顶顶栏', () => {
  test('computeCollapsibleHeaderMetrics 准确计算收缩高度、下拉放大与毛玻璃显现', () => {
    const atTop = computeCollapsibleHeaderMetrics(0, false);
    expect(atTop).toEqual({
      rowHeight: COLLAPSIBLE_TITLE_EXPANDED,
      titleScale: 1,
      backdropOpacity: 0,
      borderOpacity: 0,
    });

    const pulled = computeCollapsibleHeaderMetrics(-72, false);
    expect(pulled.titleScale).toBeCloseTo(1.06, 2);
    expect(pulled.backdropOpacity).toBe(0);

    const collapsed = computeCollapsibleHeaderMetrics(COLLAPSIBLE_SCROLL_DISTANCE, false);
    expect(collapsed.rowHeight).toBe(COLLAPSIBLE_TITLE_COMPACT);
    expect(collapsed.titleScale).toBeCloseTo(0.82, 2);
    expect(collapsed.backdropOpacity).toBe(1);
    expect(collapsed.borderOpacity).toBe(1);

    // 减弱动态保持标题字号稳定
    expect(computeCollapsibleHeaderMetrics(-50, true).titleScale).toBe(1);
    expect(computeCollapsibleHeaderMetrics(44, true).titleScale).toBe(1);
  });

  test('iOS 默认使用毛玻璃吸顶，开启减弱透明度时平滑降级为实底', async () => {
    const scrollY = { value: 30 } as never;
    await act(async () => root.render(<CollapsibleGlassHeader title="回顾" scrollY={scrollY} sidePadding={20} />));
    expect(root.container.queryAll((n) => n.type === 'BlurView')).toHaveLength(1);

    mockReduceTransparency = true;
    await act(async () => root.render(<CollapsibleGlassHeader title="回顾" scrollY={scrollY} sidePadding={20} />));
    expect(root.container.queryAll((n) => n.type === 'BlurView')).toHaveLength(0);
  });
});

describe('方案 6：窗景通顶取色与随滚动收敛', () => {
  test('全部窗景在深浅色下都有规范的顶部取色与高对比墨色配置', () => {
    for (const kind of Object.keys(WINDOW_SCENES) as (keyof typeof WINDOW_SCENES)[]) {
      expect(WINDOW_SCENE_THEMES[kind]).toBeDefined();
      for (const scheme of ['light', 'dark'] as const) {
        const tone = sceneCoverThemeOf(kind, scheme);
        expect(tone.topTint).toMatch(/^#[0-9A-F]{6}$/i);
        expect(tone.ink).toMatch(/^#[0-9A-F]{6}$/i);
        expect(tone.subInk).toMatch(/^#[0-9A-F]{6}$/i);
      }
    }
  });

  test('WindowScene 启用 topBleed 时渲染通顶取色与上沿羽化，未启用时不渲染多余羽化层', async () => {
    await act(async () => root.render(<WindowScene kind="today" height={180} />));
    expect(root.container.queryAll((n) => n.type === 'LinearGradient')).toHaveLength(0);

    await act(async () => root.render(<WindowScene kind="nest" height={180} topBleed={120} />));
    expect(root.container.queryAll((n) => n.type === 'LinearGradient')).toHaveLength(1);
    const stops = root.container.queryAll((n) => n.type === 'Stop');
    expect(stops.every((s) => s.props.stopColor === sceneCoverThemeOf('nest', 'light').topTint)).toBe(true);
  });

  test('TodayHeader 在沉浸滚动模式下顶部取今日窗景色，滚过窗景后收敛为纸面底色', async () => {
    const scrollAtTop = { value: 0 } as never;
    await act(async () =>
      root.render(
        <TodayHeader
          today="2026-12-19"
          selectedDate="2026-12-19"
          scrollY={scrollAtTop}
          collapseAt={180}
          topInset={59}
        />,
      ),
    );
    const rootAtTop = root.container.queryAll((n) => n.type === 'AnimatedView')[0]!;
    const flatTop = Object.assign(
      {},
      ...(Array.isArray(rootAtTop.props.style) ? rootAtTop.props.style : [rootAtTop.props.style]),
    );
    expect(flatTop.backgroundColor).toBe(sceneCoverThemeOf('today', 'light').topTint);

    const scrollPast = { value: 180 } as never;
    await act(async () =>
      root.render(
        <TodayHeader
          today="2026-12-19"
          selectedDate="2026-12-19"
          compact
          scrollY={scrollPast}
          collapseAt={180}
          topInset={59}
        />,
      ),
    );
    const rootPast = root.container.queryAll((n) => n.type === 'AnimatedView')[0]!;
    const flatPast = Object.assign(
      {},
      ...(Array.isArray(rootPast.props.style) ? rootPast.props.style : [rootPast.props.style]),
    );
    expect(flatPast.backgroundColor).toBe('#FFFAF0');
  });
});

describe('方案 5：搜索图标原位展开与过滤逻辑', () => {
  test('搜索图标点击原位展开为输入框，支持清空与取消收起，减弱动态切为 withTiming', async () => {
    let query = '';
    const onChangeQuery = jest.fn((next: string) => {
      query = next;
    });

    const renderBar = () =>
      root.render(
        <ExpandableSearchTopBar
          title="心情"
          onBack={jest.fn()}
          query={query}
          onChangeQuery={onChangeQuery}
          placeholder="搜索心情"
        />,
      );

    await act(async () => renderBar());
    expect(root.container.queryAll((n) => n.type === 'GlassSurface')).toHaveLength(0);
    expect(root.container.queryAll((n) => n.type === 'TextInput')).toHaveLength(0);

    // 点搜索图标：触发弹簧展开，出现输入框与取消按钮
    const trigger = root.container.queryAll(
      (n) => n.type === 'Pressable' && n.props.accessibilityLabel === '搜索心情',
    )[0]!;
    await act(async () => trigger.props.onPress());
    expect(mockSelectFeedback).toHaveBeenCalledTimes(1);
    expect(mockWithSpring).toHaveBeenCalledWith(1, expect.any(Object));
    expect(root.container.queryAll((n) => n.type === 'GlassSurface')).toHaveLength(0);
    expect(root.container.queryAll((n) => n.type === 'TextInput')).toHaveLength(1);

    // 输入关键词并点清空按钮：清空文本但保持展开
    const input = root.container.queryAll((n) => n.type === 'TextInput')[0]!;
    await act(async () => {
      input.props.onChangeText('散步');
      renderBar();
    });
    const clearBtn = root.container.queryAll(
      (n) => n.type === 'Pressable' && n.props.accessibilityLabel === '清空搜索',
    )[0]!;
    await act(async () => {
      clearBtn.props.onPress();
      renderBar();
    });
    expect(query).toBe('');
    expect(root.container.queryAll((n) => n.type === 'TextInput')).toHaveLength(1);

    // 点取消按钮：清空、收键盘并弹簧收起为圆钮
    mockWithSpring.mockClear();
    const cancelBtn = root.container.queryAll(
      (n) => n.type === 'Pressable' && n.props.accessibilityLabel === '取消搜索',
    )[0]!;
    await act(async () => {
      cancelBtn.props.onPress();
      renderBar();
    });
    expect(mockKeyboardDismiss).toHaveBeenCalledTimes(1);
    expect(mockWithSpring).toHaveBeenCalledWith(0, expect.any(Object));
    expect(root.container.queryAll((n) => n.type === 'TextInput')).toHaveLength(0);

    // 减弱动态模式下改用 withTiming
    mockReducedMotion = true;
    mockWithSpring.mockClear();
    mockWithTiming.mockClear();
    await act(async () => renderBar());
    const reducedTrigger = root.container.queryAll(
      (n) => n.type === 'Pressable' && n.props.accessibilityLabel === '搜索心情',
    )[0]!;
    await act(async () => reducedTrigger.props.onPress());
    expect(mockWithSpring).not.toHaveBeenCalled();
    expect(mockWithTiming).toHaveBeenCalledWith(1, { duration: 160 });
  });

  test('心情手账与历史记录搜索纯函数覆盖正文、表情、关联项目与备注', () => {
    const moods: MoodEntity[] = [
      {
        id: 'm1',
        date: '2026-12-18',
        face: 'happy',
        text: '傍晚微风很舒服',
        photos: [{ id: 'ph1', fileName: 'a.jpg', width: 100, height: 100, sortOrder: 0 }],
        projects: [{ projectId: 'p1', projectNameSnapshot: '晚饭后散步' }],
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: 'm2',
        date: '2026-12-19',
        face: 'calm',
        text: '安静看书半小时',
        photos: [],
        projects: [{ projectId: 'p2', projectNameSnapshot: '每日阅读' }],
        createdAt: 2,
        updatedAt: 2,
      },
    ];

    expect(filterMoodEntries(moods, 'all', '微风').map((m) => m.id)).toEqual(['m1']);
    expect(filterMoodEntries(moods, 'all', '平静').map((m) => m.id)).toEqual(['m2']);
    expect(filterMoodEntries(moods, 'all', '散步').map((m) => m.id)).toEqual(['m1']);
    expect(filterMoodEntries(moods, 'photos', '看书')).toEqual([]);
    expect(filterMoodEntries(moods, 'review', '2026-12-19').map((m) => m.id)).toEqual(['m2']);

    const projects = new Map<string, ProjectEntity>([
      [
        'p1',
        {
          id: 'p1',
          name: '喝水',
          iconId: 'health/water-cup',
          colorId: 'sage',
          unit: 'ml',
          rule: { kind: 'daily', timesPerDay: 2000 },
          startDate: '2026-01-01',
          endDate: null,
          pausedAt: null,
          graduatedAt: null,
          sortOrder: 0,
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      [
        'p2',
        {
          id: 'p2',
          name: '阅读',
          iconId: 'study/book',
          colorId: 'amber',
          unit: '分钟',
          rule: { kind: 'daily', timesPerDay: 30 },
          startDate: '2026-01-01',
          endDate: null,
          pausedAt: null,
          graduatedAt: null,
          sortOrder: 1,
          createdAt: 1,
          updatedAt: 1,
        },
      ],
    ]);

    const days: HistoryDay[] = [
      {
        date: '2026-12-19',
        records: [
          {
            id: 'r1',
            projectId: 'p1',
            localDate: '2026-12-19',
            occurredAt: 1,
            valueMinor: 250,
            note: '加了一片柠檬',
            source: 'app',
          },
          {
            id: 'r2',
            projectId: 'p2',
            localDate: '2026-12-19',
            occurredAt: 2,
            valueMinor: 1800,
            note: '读完第三章',
            source: 'focus',
          },
        ],
      },
      {
        date: '2026-12-18',
        records: [
          {
            id: 'r3',
            projectId: 'p1',
            localDate: '2026-12-18',
            occurredAt: 3,
            valueMinor: 250,
            note: null,
            source: 'app',
          },
        ],
      },
    ];

    expect(
      filterHistoryDays(days, projects, '柠檬').map((d) => ({ date: d.date, ids: d.records.map((r) => r.id) })),
    ).toEqual([{ date: '2026-12-19', ids: ['r1'] }]);
    expect(filterHistoryDays(days, projects, '阅读').map((d) => d.date)).toEqual(['2026-12-19']);
    expect(filterHistoryDays(days, projects, '不存在的词')).toEqual([]);
  });
});

describe('回顾手账', () => {
  test('今天和历史直接使用同一个已保存的心情表情，未选表情时不猜测心情', async () => {
    const mood: MoodEntity = {
      id: 'm',
      date: '2026-12-19',
      face: 'sad',
      text: '明天又要上班了',
      photos: [],
      projects: [],
      createdAt: 1,
      updatedAt: 1,
    };
    for (const today of [true, false]) {
      await act(async () => root.render(<MoodEntry today={today} mood={mood} onPress={jest.fn()} />));
      expect(root.container.queryAll((n) => n.type === 'MoodFaceIcon' && n.props.face === 'sad')).toHaveLength(1);
      expect(root.container.queryAll((n) => n.type === 'SpotIllustration')).toHaveLength(0);
    }
    await act(async () => root.render(<MoodEntry today mood={{ ...mood, face: null }} onPress={jest.fn()} />));
    expect(root.container.queryAll((n) => n.type === 'MoodFaceIcon')).toHaveLength(0);
  });

  test('同日连续记录合并后能展开并按原顺序逐条打开', async () => {
    const date = '2026-12-19';
    const project = {
      id: 'water',
      name: '喝水',
      unit: 'ml',
      ruleVersions: [
        { effectiveFrom: date, rule: { kind: 'daily', timesPerDay: 2000, measure: { mode: 'amount', precision: 0 } } },
      ],
    } as ProjectEntity;
    const records = [500, 250].map((valueMinor, i) => ({
      id: 'c' + i,
      projectId: project.id,
      date,
      source: 'app' as const,
      valueMinor,
      checkedAt: 2 - i,
      createdAt: 2 - i,
      note: null,
    }));
    await act(async () =>
      root.render(<RecordDay day={{ date, records }} projects={new Map([[project.id, project]])} />),
    );
    const buttons = () => root.container.queryAll((n) => n.type === 'Pressable');
    expect(buttons()).toHaveLength(1);
    await act(async () => buttons()[0]!.props.onPress());
    expect(buttons()).toHaveLength(3);
    await act(async () => buttons()[2]!.props.onPress());
    expect(openRecordDetail).toHaveBeenCalledWith(records[1], project);
  });
});
