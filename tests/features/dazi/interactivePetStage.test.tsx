import { act } from 'react';
import { createRoot } from 'test-renderer';

import type { Nest } from '@/domain/dazi/nest';
import { InteractivePetStage } from '@/features/dazi/nest/InteractivePetStage';
import { PetSpritePlayer } from '@/features/dazi/nest/PetSpritePlayer';
import {
  PET_ACCESSORY_ANCHORS,
  pickAutonomousPetAction,
  resolvePetAmbientState,
  resolvePetTimeOfDay,
  resolvePetToy,
  resolveTapZone,
  summarizeNestPetContext,
} from '@/features/dazi/nest/petStageConfig';
import { feedback } from '@/platform/feedback';
import { haptics } from '@/platform/haptics';

type GestureCallbacks = {
  kind: 'tap' | 'pan';
  config: Record<string, unknown>;
};

const capturedGestures: GestureCallbacks[] = [];

jest.mock('react-native', () => {
  const React = require('react');
  const make = (name: string) => {
    const Comp = ({ children, ...props }: { children?: React.ReactNode; [k: string]: unknown }) =>
      React.createElement(name, props, children);
    Comp.displayName = name;
    return Comp;
  };
  return {
    ActivityIndicator: make('ActivityIndicator'),
    View: make('View'),
    Text: make('Text'),
    Image: make('Image'),
    Pressable: make('Pressable'),
    StyleSheet: {
      create: <T extends Record<string, unknown>>(s: T) => s,
      flatten: (s: unknown) => s,
      absoluteFill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
      hairlineWidth: 1,
    },
    useWindowDimensions: () => ({ width: 393, height: 852, scale: 3, fontScale: 1 }),
  };
});

jest.mock('react-native-gesture-handler', () => {
  const React = require('react');
  return {
    GestureDetector: ({ children, gesture }: { children?: React.ReactNode; gesture?: unknown }) =>
      React.createElement('GestureDetector', { gesture }, children),
    useTapGesture: (config: Record<string, unknown>) => {
      const entry: GestureCallbacks = { kind: 'tap', config };
      capturedGestures.push(entry);
      return entry;
    },
    usePanGesture: (config: Record<string, unknown>) => {
      const entry: GestureCallbacks = { kind: 'pan', config };
      capturedGestures.push(entry);
      return entry;
    },
    useCompetingGestures: (...gestures: unknown[]) => ({ kind: 'competing', gestures }),
  };
});

jest.mock('react-native-reanimated', () => {
  const React = require('react');
  const make = (name: string) => {
    const Comp = ({ children, ...props }: { children?: React.ReactNode; [k: string]: unknown }) =>
      React.createElement(name, props, children);
    Comp.displayName = name;
    return Comp;
  };
  const Animated = { View: make('AnimatedView') };
  const fade = { duration: () => ({}) };
  return {
    __esModule: true,
    default: Animated,
    Easing: {
      out: (fn: unknown) => fn,
      inOut: (fn: unknown) => fn,
      quad: (v: number) => v,
      sin: (v: number) => v,
      bezier: () => (v: number) => v,
    },
    FadeIn: fade,
    FadeOut: fade,
    cancelAnimation: jest.fn(),
    useSharedValue: <T,>(init: T) => ({ value: init }),
    useAnimatedStyle: (fn: () => Record<string, unknown>) => fn(),
    withTiming: <T,>(v: T) => v,
    withSpring: <T,>(v: T) => v,
    withDelay: <T,>(_d: number, v: T) => v,
    withRepeat: <T,>(v: T) => v,
    withSequence: (...args: unknown[]) => args[args.length - 1],
  };
});

jest.mock('react-native-worklets', () => ({
  scheduleOnRN: (fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args),
}));

jest.mock('react-native-svg', () => {
  const React = require('react');
  const make = (name: string) => {
    const Comp = ({ children, ...props }: { children?: React.ReactNode; [k: string]: unknown }) =>
      React.createElement(name, props, children);
    Comp.displayName = name;
    return Comp;
  };
  return {
    __esModule: true,
    default: make('Svg'),
    Defs: make('Defs'),
    LinearGradient: make('LinearGradient'),
    Stop: make('Stop'),
    Rect: make('Rect'),
    Path: make('Path'),
    Circle: make('Circle'),
    Ellipse: make('Ellipse'),
    G: make('G'),
  };
});

jest.mock('@/ui/theme/ThemeProvider', () => ({
  useTheme: () => ({
    scheme: 'light' as const,
    colors: {
      text: '#352D26',
      textSecondary: '#756857',
      textMuted: '#A59A8B',
      card: '#FFFDF7',
      petal: '#D96127',
    },
  }),
}));

jest.mock('@/ui/motion', () => ({
  useMotionReduced: () => false,
  springs: { soft: {}, gentle: {} },
  timing: { fast: { duration: 120 } },
}));

jest.mock('@/platform/clock', () => {
  let nowMs = 1_797_686_400_000;
  return {
    clock: {
      now: () => {
        nowMs += 200;
        return nowMs;
      },
      today: () => '2026-12-19',
    },
  };
});

jest.mock('@/platform/haptics', () => ({
  haptics: {
    selection: jest.fn(() => true),
    light: jest.fn(() => true),
    soft: jest.fn(() => true),
    success: jest.fn(() => true),
    warning: jest.fn(() => true),
  },
  resetHapticsThrottle: jest.fn(),
}));

jest.mock('@/platform/sound', () => ({
  playSound: jest.fn(),
  releaseSounds: jest.fn(),
  setSoundFocusRunning: jest.fn(),
  stopSounds: jest.fn(),
}));

jest.mock('@/ui/windowJournal/assets', () => ({
  PET_ROOMS: { 'window-sunny': 100 },
  PET_SPRITES: {
    cat: { idle: 1, happy: 2, paw: 3, picked: 4, play: 5, sleep: 6 },
    dog: { idle: 11, happy: 12, paw: 13, picked: 14, play: 15, sleep: 16 },
  },
  PET_TOYS: { yarn: 21, ball: 22 },
  SPOT_OBJECTS: { letter: 31 },
  sceneCoverThemeOf: () => ({ topTint: '#E2E4C6', ink: '#2F432E', subInk: '#5B624B' }),
}));

function makeNest(overrides: Partial<Nest> = {}): Nest {
  return {
    id: 'nest-1',
    name: '晨跑小队',
    pet: 'dog',
    petName: '栗子',
    me: 'm1',
    createdAt: 1_797_000_000_000,
    footprints: 5,
    members: [
      { id: 'm1', alias: '我', owner: true },
      { id: 'm2', alias: '二狗子', owner: false },
    ],
    rows: [
      {
        id: 'row-1',
        participants: [
          {
            memberId: 'm1',
            visibility: 'percent',
            name: '喝水',
            kind: 'amount',
            revision: 1,
            progress: { date: '2026-12-19', percent: 0 },
          },
          {
            memberId: 'm2',
            visibility: 'percent',
            name: '喝水',
            kind: 'amount',
            revision: 1,
            progress: { date: '2026-12-19', percent: 100 },
          },
        ],
      },
    ],
    messages: [],
    ...overrides,
  };
}

function textOf(root: ReturnType<typeof createRoot>): string {
  return root.container
    .queryAll((n) => n.type === 'Text')
    .map((n) => {
      const c = n.props.children;
      return Array.isArray(c) ? c.join('') : String(c ?? '');
    })
    .join(' ');
}

describe('petStageConfig 情境与挂点逻辑', () => {
  test('按点击归一化坐标准确区分为脑袋、爪子与肚子尾巴热区', () => {
    expect(resolveTapZone(0.5, 0.25)).toBe('head');
    expect(resolveTapZone(0.32, 0.78)).toBe('paw');
    expect(resolveTapZone(0.75, 0.7)).toBe('belly');
  });

  test('早/午/晚/深夜时段与猫狗玩具配置正确映射', () => {
    expect(resolvePetTimeOfDay(8)).toBe('morning');
    expect(resolvePetTimeOfDay(14)).toBe('afternoon');
    expect(resolvePetTimeOfDay(19)).toBe('evening');
    expect(resolvePetTimeOfDay(23)).toBe('night');
    expect(resolvePetTimeOfDay(2)).toBe('night');

    expect(resolvePetToy('cat').id).toBe('yarn');
    expect(resolvePetToy('dog').id).toBe('ball');
    expect(resolvePetToy('cat', { props: { right: 'ball' } }).id).toBe('ball');
  });

  test('双人小窝的旧成员缺少昵称时显示搭子', () => {
    const nest = makeNest();
    const members = nest.members.map((m) => ({ ...m, nickname: '　', alias: '' }));
    const context = summarizeNestPetContext(
      { ...nest, members },
      {
        hour: 15,
        todayStr: '2026-12-19',
        hasUnreadMessages: false,
      },
    );
    expect(context.partnerDoneAlias).toBe('搭子');
  });

  test('情境状态正确响应碰爪日、未读消息、搭子先达标与深夜打盹', () => {
    const nest = makeNest();
    const partnerDoneCtx = summarizeNestPetContext(nest, {
      hour: 15,
      todayStr: '2026-12-19',
      hasUnreadMessages: false,
    });
    expect(partnerDoneCtx.partnerDoneCount).toBe(1);
    expect(partnerDoneCtx.partnerDoneAlias).toBe('二狗子');

    const partnerMood = resolvePetAmbientState(partnerDoneCtx, 'light');
    expect(partnerMood.situation).toBe('partnerDone');
    expect(partnerMood.situationLine).toContain('二狗子');

    const pawMood = resolvePetAmbientState({ ...partnerDoneCtx, pawDate: '2026-12-19' }, 'light');
    expect(pawMood.situation).toBe('pawTouch');
    expect(pawMood.basePose).toBe('paw');
    expect(pawMood.showBloom).toBe(true);

    const nightMood = resolvePetAmbientState({ ...partnerDoneCtx, partnerDoneCount: 0, hour: 23 }, 'dark');
    expect(nightMood.situation).toBe('lateNight');
    expect(nightMood.basePose).toBe('sleep');
    expect(nightMood.showSnooze).toBe(true);
  });

  test('猫和边牧全部 6 个姿态均预留合法的 head/neck/body 穿戴挂点', () => {
    for (const species of ['cat', 'dog'] as const) {
      for (const pose of ['idle', 'happy', 'paw', 'picked', 'play', 'sleep'] as const) {
        const anchors = PET_ACCESSORY_ANCHORS[species][pose];
        for (const slot of ['head', 'neck', 'body'] as const) {
          expect(anchors[slot].x).toBeGreaterThan(0);
          expect(anchors[slot].x).toBeLessThan(1);
          expect(anchors[slot].y).toBeGreaterThan(0);
          expect(anchors[slot].y).toBeLessThan(1);
        }
      }
    }
  });

  test('自主行为决策在窗台安全区内轮换挪窝、轻拨玩具与未读信封张望', () => {
    const mailWander = pickAutonomousPetAction({
      step: 4,
      currentX: 20,
      maxOffsetX: 100,
      hasUnreadMessages: true,
    });
    expect(mailWander.kind).toBe('wander');
    if (mailWander.kind === 'wander') {
      expect(mailWander.targetX).toBeLessThan(0);
    }

    const greet = pickAutonomousPetAction({
      step: 1,
      currentX: 0,
      maxOffsetX: 100,
      hasUnreadMessages: false,
    });
    expect(greet.kind).toBe('greet');

    const curious = pickAutonomousPetAction({
      step: 3,
      currentX: 0,
      maxOffsetX: 100,
      hasUnreadMessages: false,
    });
    expect(curious.kind).toBe('curious');
  });
});

describe('PetSpritePlayer 静态姿态图片', () => {
  test('虎斑猫和边牧都预挂六张静态图片并只显示当前姿态', async () => {
    const catRoot = createRoot();
    await act(async () => {
      catRoot.render(<PetSpritePlayer pet="cat" pose="idle" />);
    });
    const catImages = catRoot.container.queryAll((n) => n.type === 'Image');
    expect(catImages.map((image) => image.props.source)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(catImages.map((image) => image.props.style[1].opacity)).toEqual([1, 0, 0, 0, 0, 0]);

    const dogRoot = createRoot();
    await act(async () => {
      dogRoot.render(<PetSpritePlayer pet="dog" pose="paw" />);
    });
    const dogImages = dogRoot.container.queryAll((n) => n.type === 'Image');
    expect(dogImages.map((image) => image.props.source)).toEqual([11, 12, 13, 14, 15, 16]);
    expect(dogImages.map((image) => image.props.style[1].opacity)).toEqual([0, 0, 1, 0, 0, 0]);
  });
});

describe('InteractivePetStage 互动与半屏展开', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    capturedGestures.length = 0;
    feedback._resetForTest();
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('边牧舞台支持点信封、展开/收起半屏、以及未来穿戴与软垫扩展槽', async () => {
    const onPressMail = jest.fn();
    const onExpandedChange = jest.fn();
    const renderCushionLayer = jest.fn(() => null);
    const renderAccessory = jest.fn(() => null);
    const situation = summarizeNestPetContext(makeNest(), {
      hour: 15,
      todayStr: '2026-12-19',
      hasUnreadMessages: true,
    });

    const root = createRoot();
    await act(async () => {
      root.render(
        <InteractivePetStage
          pet="dog"
          petName="栗子"
          situation={situation}
          appearance={{ roomId: 'window-sunny', cushionId: 'plaid-blue', accessories: { head: 'hat-straw' } }}
          hasUnreadMessages
          onPressMail={onPressMail}
          onExpandedChange={onExpandedChange}
          renderCushionLayer={renderCushionLayer}
          renderAccessory={renderAccessory}
        />,
      );
    });

    expect(renderCushionLayer).toHaveBeenCalledWith(expect.objectContaining({ cushionId: 'plaid-blue' }));
    expect(renderAccessory).toHaveBeenCalledWith(expect.objectContaining({ slot: 'head', itemId: 'hat-straw' }));

    // 点击左侧蜡封信封打开消息盒
    const mailBtn = root.container.queryAll((n) => n.props.accessibilityLabel === '拆开搭子新消息')[0]!;
    expect(mailBtn).toBeDefined();
    await act(async () => {
      (mailBtn.props.onPress as () => void)();
    });
    expect(onPressMail).toHaveBeenCalledTimes(1);

    // 点击右上角展开成半屏互动窗台
    const expandBtn = root.container.queryAll((n) => n.props.accessibilityLabel === '展开互动窗台')[0]!;
    expect(expandBtn).toBeDefined();
    await act(async () => {
      (expandBtn.props.onPress as () => void)();
    });
    expect(onExpandedChange).toHaveBeenCalledWith(true);
    expect(textOf(root)).toContain('收起');
    expect(textOf(root)).toContain('小网球');

    // 再次点击收起
    const collapseBtn = root.container.queryAll((n) => n.props.accessibilityLabel === '收起互动窗台')[0]!;
    expect(collapseBtn).toBeDefined();
    await act(async () => {
      (collapseBtn.props.onPress as () => void)();
    });
    expect(onExpandedChange).toHaveBeenCalledWith(false);

    // 收起后的第一次点击必须立即重新展开，不能被上一轮手势状态吞掉
    const firstReopenBtn = root.container.queryAll((n) => n.props.accessibilityLabel === '展开互动窗台')[0]!;
    expect(firstReopenBtn).toBeDefined();
    await act(async () => {
      (firstReopenBtn.props.onPress as () => void)();
    });
    expect(onExpandedChange.mock.calls.map(([next]) => next)).toEqual([true, false, true]);
    expect(root.container.queryAll((n) => n.props.accessibilityLabel === '互动宠物栗子')).toHaveLength(1);

    const collapsePan = capturedGestures.find((g) => g.kind === 'pan' && g.config.activeOffsetY === -18);
    expect(collapsePan).toBeDefined();
    await act(async () => {
      (collapsePan!.config.onDeactivate as (event: { translationY: number; velocityY: number }) => void)({
        translationY: -30,
        velocityY: 0,
      });
    });
    expect(onExpandedChange.mock.calls.map(([next]) => next)).toEqual([true, false, true, false]);
  });

  test('分部位轻点、连点 3 次彩蛋、揉搓与拎起拖拽均触发对应反馈与气泡', async () => {
    const onLock = jest.fn();
    const situation = summarizeNestPetContext(makeNest({ pet: 'cat', petName: '滚滚' }), {
      hour: 10,
      todayStr: '2026-12-19',
      hasUnreadMessages: false,
    });

    const root = createRoot();
    await act(async () => {
      root.render(
        <InteractivePetStage pet="cat" petName="滚滚" situation={situation} onInteractionLockChange={onLock} />,
      );
    });

    // petTapGesture 是第一个 useTapGesture
    const petTap = capturedGestures.find((g) => g.kind === 'tap');
    expect(petTap).toBeDefined();
    const onTap = petTap!.config.onActivate as (e: { x: number; y: number }) => void;

    // 1) 点脑袋 + 点爪子 + 第 3 下触发连点彩蛋
    await act(async () => {
      onTap({ x: 90, y: 30 });
    });
    expect(haptics.soft).toHaveBeenCalled();
    expect(textOf(root)).toContain('滚滚');

    jest.advanceTimersByTime(300);
    await act(async () => {
      onTap({ x: 40, y: 150 });
    });
    expect(haptics.light).toHaveBeenCalled();

    jest.advanceTimersByTime(300);
    await act(async () => {
      onTap({ x: 90, y: 30 });
    });
    expect(textOf(root)).toMatch(/滚滚.*(花瓣|打了个滚)/);

    // 2) 横向揉搓锁定并解锁外层滚动，同时触发轻柔呼噜微震
    jest.advanceTimersByTime(500);
    const rubPan = capturedGestures.find((g) => g.kind === 'pan' && Array.isArray(g.config.activeOffsetX));
    expect(rubPan).toBeDefined();
    await act(async () => {
      (rubPan!.config.onActivate as () => void)();
      (rubPan!.config.onUpdate as (e: { translationX: number; changeX: number }) => void)({
        translationX: 16,
        changeX: 5,
      });
      (rubPan!.config.onDeactivate as () => void)();
    });
    expect(onLock).toHaveBeenCalledWith(true);
    expect(onLock).toHaveBeenCalledWith(false);
    expect(haptics.selection).toHaveBeenCalled();

    // 3) 长按拎起与落地
    const liftPan = capturedGestures.find((g) => g.kind === 'pan' && g.config.activateAfterLongPress === 200);
    expect(liftPan).toBeDefined();
    await act(async () => {
      (liftPan!.config.onActivate as () => void)();
    });
    expect(textOf(root)).toContain('抱起来');
    await act(async () => {
      (liftPan!.config.onDeactivate as () => void)();
    });
    expect(textOf(root)).toMatch(/滚滚.*(毯|位置|落地)/);

    // 4) 轻点红毛线球触发猫咪扑球气泡
    jest.advanceTimersByTime(400);
    const allTaps = capturedGestures.filter((g) => g.kind === 'tap');
    const toyTap = allTaps[1];
    expect(toyTap).toBeDefined();
    await act(async () => {
      (toyTap!.config.onActivate as () => void)();
    });
    expect(textOf(root)).toMatch(/滚滚(?:一把按住|扑过去|一爪拍回)/);
  });

  test('猫和边牧统一使用静态水粉姿态且不显示方案切换入口', async () => {
    const catSituation = summarizeNestPetContext(makeNest({ pet: 'cat', petName: '滚滚' }), {
      hour: 10,
      todayStr: '2026-12-19',
      hasUnreadMessages: false,
    });
    const dogSituation = summarizeNestPetContext(makeNest(), {
      hour: 10,
      todayStr: '2026-12-19',
      hasUnreadMessages: false,
    });

    const root = createRoot();
    await act(async () => {
      root.render(<InteractivePetStage pet="cat" petName="滚滚" situation={catSituation} />);
    });
    expect(
      root.container.queryAll((n) => n.type === 'Image' && Number(n.props.source) >= 1 && Number(n.props.source) <= 6),
    ).not.toHaveLength(0);
    expect(root.container.queryAll((n) => String(n.props.accessibilityLabel ?? '').startsWith('切换到'))).toHaveLength(
      0,
    );

    await act(async () => {
      root.render(<InteractivePetStage pet="dog" petName="栗子" situation={dogSituation} />);
    });
    expect(
      root.container.queryAll(
        (n) => n.type === 'Image' && Number(n.props.source) >= 11 && Number(n.props.source) <= 16,
      ),
    ).not.toHaveLength(0);
  });
});
