import { act, Fragment, type ReactNode } from 'react';
import { createRoot } from 'test-renderer';

import { openBadgeDetail } from '@/features/achievement/BadgeDetailSheet';
import { MoodEditor } from '@/features/mood/MoodEditor';
import { media } from '@/platform/media';
import { overlay, useOverlayStore } from '@/stores/overlayQueue';
import { MenuView } from '@/ui/overlay/MenuView';

const mockBack = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: mockBack }),
  usePreventRemove: () => jest.fn(),
}));

jest.mock('react-native', () => ({
  AppState: { addEventListener: () => ({ remove: jest.fn() }) },
  BackHandler: { addEventListener: () => ({ remove: jest.fn() }) },
  Image: 'Image',
  Platform: { OS: 'ios' },
  Modal: 'Modal',
  KeyboardAvoidingView: 'KeyboardAvoidingView',
  FlatList: 'FlatList',
  Keyboard: { dismiss: jest.fn() },
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  TextInput: 'TextInput',
  StyleSheet: {
    create: (styles: unknown) => styles,
    absoluteFill: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
    hairlineWidth: 1,
  },
  View: 'View',
  useWindowDimensions: () => ({ width: 393, height: 852, fontScale: 1 }),
}));

jest.mock('react-native-gesture-handler', () => ({
  GestureDetector: ({ children }: { children: ReactNode }) => children,
  usePanGesture: () => ({}),
}));

jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'AnimatedView' },
  FadeIn: { duration: (ms: number) => ({ type: 'FadeIn', duration: ms }) },
  FadeOut: { duration: (ms: number) => ({ type: 'FadeOut', duration: ms }) },
  interpolateColor: (progress: number, _range: number[], colors: string[]) => (progress >= 1 ? colors[1] : colors[0]),
  useAnimatedStyle: (fn?: () => Record<string, unknown>) => (typeof fn === 'function' ? fn() : {}),
  useSharedValue: (value: unknown) => ({ value }),
  withSpring: (value: number) => value,
  withTiming: (value: number) => value,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 59, bottom: 34, left: 0, right: 0 }),
}));

jest.mock('react-native-worklets', () => ({
  scheduleOnRN: (fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args),
}));

jest.mock('@/platform/feedback', () => ({
  feedback: {
    select: jest.fn(),
    revealNewPrint: jest.fn(),
    mutateSuccess: jest.fn(),
    softState: jest.fn(),
    error: jest.fn(),
    dragSlot: jest.fn(),
  },
}));
jest.mock('@/platform/haptics', () => ({ haptics: { soft: jest.fn(), selection: jest.fn() } }));
jest.mock('@/platform/kv', () => ({
  kv: { getJSON: () => null, setJSON: jest.fn(), remove: jest.fn() },
}));
jest.mock('@/platform/media', () => ({
  media: {
    exists: () => true,
    pickFromLibrary: jest.fn(async () => ({ kind: 'canceled' })),
    takePhoto: jest.fn(async () => ({ kind: 'canceled' })),
    process: jest.fn(),
    remove: jest.fn(),
    uri: (f: string) => f,
  },
}));

jest.mock('@/services/achievementService', () => ({
  achievementService: {
    gallerySnapshot: () => ({
      unlocks: [{ id: 'A02', unlockedAt: 1765500000000 }],
      owned: new Set(['A02']),
      progress: {},
    }),
  },
}));
jest.mock('@/services/queries', () => ({
  getDayView: () => ({
    items: ['喝水', '阅读', '冥想', '运动', '散步', '早睡', '写日记', '练琴'].map((name, index) => ({
      project: { id: name, name },
      state: { count: index === 7 ? 1 : 0 },
    })),
  }),
  getProject: () => null,
}));
jest.mock('@/services/moodService', () => ({
  moodService: { saveDraft: jest.fn(), delete: jest.fn() },
}));
jest.mock('@/stores/achievementSignals', () => ({
  useNewBadges: Object.assign(
    (selector: (s: { ids: string[]; dismiss: () => void }) => unknown) => selector({ ids: [], dismiss: jest.fn() }),
    { getState: () => ({ ids: [] }) },
  ),
}));

jest.mock('react-native-svg', () => ({
  __esModule: true,
  default: 'Svg',
  Defs: 'Defs',
  LinearGradient: 'LinearGradient',
  Rect: 'Rect',
  Stop: 'Stop',
}));

jest.mock('@/ui/badges', () => ({ Badge: 'Badge' }));
jest.mock('@/ui/windowJournal/SketchPrimitives', () => ({
  SketchBox: 'SketchBox',
  SketchButton: 'SketchButton',
  SketchChip: 'SketchChip',
  SketchUnderline: 'SketchUnderline',
  WashiTape: 'WashiTape',
  useSketchPalette: () => ({
    cardFill: '#FFFBF2',
    ink: '#ccc',
    inkSoft: '#ddd',
    trackFill: '#eee',
    mossMid: '#51694B',
  }),
}));
jest.mock('@/ui/windowJournal/PoppyMark', () => ({ PoppyMark: 'PoppyMark' }));
jest.mock('@/ui/components/AppText', () => ({ AppText: 'AppText' }));
jest.mock('@/ui/components/Chip', () => ({ Chip: 'Chip' }));
jest.mock('@/ui/components/KeyboardForm', () => ({
  dismissOnBlank: {},
  KeyboardForm: ({ children }: { children: ReactNode }) => children,
  KeyboardScrollView: ({ children }: { children: ReactNode }) => children,
}));
jest.mock('@/ui/components/TextField', () => ({ TextField: 'TextField' }));
jest.mock('@/ui/components/TopBar', () => ({ RoundIconButton: 'RoundIconButton' }));
jest.mock('@/ui/icons/Icon', () => ({ Icon: 'Icon' }));
jest.mock('@/ui/motion', () => ({
  useMotionReduced: () => true,
  springs: { bouncy: {} },
  timing: { fast: {}, slow: {} },
}));
jest.mock('@/ui/theme/ThemeProvider', () => ({
  useTheme: () => ({
    colors: { background: '#FFFAF0', hairline: '#E9E0CD', link: '#405B3F', textMuted: '#8E806E' },
  }),
}));
jest.mock('@/ui/windowJournal/assets', () => ({
  ALBUM_PRINTS: {
    A02: { source: 1, backdrop: '#5A4728', dominantLight: '#F9E79F' },
    A05: { source: 2, backdrop: '#6B483D', dominantLight: '#F3C1AC' },
    A01: { source: 3, backdrop: '#365047', dominantLight: '#CBE3EB' },
    A15: { source: 4, backdrop: '#1C3640', dominantLight: '#284B57' },
  },
}));
jest.mock('@/ui/windowJournal/GlassSurface', () => ({
  GlassSurface: 'GlassSurface',
  GlassGroup: 'GlassGroup',
}));
jest.mock('@/ui/windowJournal/NavIcons', () => ({ JournalIcon: 'JournalIcon' }));
jest.mock('@/ui/windowJournal/PoppyMark', () => ({ PoppyMark: 'PoppyMark' }));
jest.mock('@/ui/windowJournal/SpotIllustration', () => ({ SpotIllustration: 'SpotIllustration' }));
jest.mock('@/features/mood/MoodFacePicker', () => ({ MoodFacePicker: 'MoodFacePicker' }));
jest.mock('@/features/mood/MoodPhotoGrid', () => ({ MoodPhotoGrid: 'MoodPhotoGrid' }));
jest.mock('@/features/mood/PhotoViewer', () => ({ PhotoViewer: 'PhotoViewer' }));

let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  jest.clearAllMocks();
  useOverlayStore.setState({ modal: null, menu: null, toast: null, sheets: [], dialog: null });
  root = createRoot();
});

afterEach(async () => {
  await act(async () => root.unmount());
});

test('图鉴单幅浏览：底片条固定高度与宽度不撑坏页面，顶部收起按钮层级置顶且点击可关闭', async () => {
  openBadgeDetail('A02', ['A05', 'A02', 'A01', 'A15']);
  const modal = useOverlayStore.getState().modal!;
  expect(modal).not.toBeNull();

  await act(async () =>
    root.render(<Fragment>{modal.render(() => useOverlayStore.setState({ modal: null }))}</Fragment>),
  );

  // 底部玻璃底片条具有确定的高度 60 与有限宽度，不会垂直拉满遮挡画布
  const glassNodes = root.container.queryAll((n) => n.type === 'GlassSurface');
  const filmstripGlass = glassNodes.find((n) => n.props.variant === 'darkPill');
  expect(filmstripGlass).toBeDefined();
  const flatStyle = Object.assign(
    {},
    ...(Array.isArray(filmstripGlass!.props.style) ? filmstripGlass!.props.style : [filmstripGlass!.props.style]),
  );
  expect(flatStyle.height).toBe(60);
  expect(typeof flatStyle.width).toBe('number');
  expect(flatStyle.width).toBeGreaterThan(0);
  expect(flatStyle.width).toBeLessThanOrEqual(353);

  // 点击底片条切换到另一幅纪念画后，背景平滑切换到对应主色
  const targetThumb = root.container.queryAll(
    (n) => n.type === 'Pressable' && n.props.accessibilityState?.selected === false,
  )[0];
  expect(targetThumb).toBeDefined();
  await act(async () => targetThumb.props.onPress());
  const viewerRoot = root.container.queryAll((n) => n.type === 'AnimatedView')[0];
  const rootStyle = Object.assign(
    {},
    ...(Array.isArray(viewerRoot!.props.style) ? viewerRoot!.props.style : [viewerRoot!.props.style]),
  );
  expect(rootStyle.backgroundColor).toBe('#6B483D');

  // 顶部栏左右按钮存在且点击收起可关闭模态层
  const closeBtn = root.container.queryAll(
    (n) => n.type === 'Pressable' && n.props.accessibilityLabel === '关闭纪念画',
  )[0];
  expect(closeBtn).toBeDefined();
  await act(async () => closeBtn.props.onPress());
  expect(useOverlayStore.getState().modal).toBeNull();
});

test('心情编辑页：纸面工具栏打开照片面板，关闭后唤起相册', async () => {
  await act(async () => root.render(<MoodEditor date="2026-12-19" saved={null} />));

  const toolbarGlass = root.container.queryAll((n) => n.type === 'GlassSurface' && n.props.variant === 'pill')[0];
  expect(toolbarGlass).toBeUndefined();

  const photoBtn = root.container.queryAll((n) => {
    if (n.type !== 'Pressable') return false;
    const texts = n
      .queryAll((c) => c.type === 'AppText')
      .map((c) => (Array.isArray(c.props.children) ? c.props.children.join('') : String(c.props.children ?? '')));
    return texts.some((t) => t.includes('照片'));
  })[0];
  expect(photoBtn).toBeDefined();

  await act(async () => photoBtn.props.onPress());
  expect(useOverlayStore.getState().menu).toBeNull();
  const sheet = useOverlayStore.getState().sheets[0];
  await act(async () => root.render(sheet.render(() => overlay.closeSheet(sheet.id))));
  expect(root.container.queryAll((n) => n.type === 'AppText').map((n) => n.props.children)).toEqual([
    '从相册选',
    '拍一张',
  ]);
  expect(media.pickFromLibrary).not.toHaveBeenCalled();
  await act(async () => root.container.queryAll((n) => n.type === 'Pressable')[0].props.onPress());
  expect(media.pickFromLibrary).toHaveBeenCalledWith(5);
  expect(useOverlayStore.getState().sheets).toHaveLength(0);
});

test('关联项目优先显示打过卡的项目，多选时位置稳定，完整列表可搜索，重新打开优先展示已选', async () => {
  const button = (name: string) =>
    root.container.queryAll((n) => n.type === 'Pressable' && n.props.accessibilityLabel === name)[0];
  const press = async (name: string) => act(async () => button(name).props.onPress());
  const names = () =>
    root.container.queryAll((n) => n.props.accessibilityRole === 'checkbox').map((n) => n.props.accessibilityLabel);
  await act(async () => root.render(<MoodEditor date="2026-12-19" saved={null} />));
  await press('关联项目');
  const first = ['练琴', '喝水', '阅读', '冥想', '运动'];
  expect(names()).toEqual(first);
  await press('阅读');
  await press('冥想');
  expect(names()).toEqual(first);
  expect(button('阅读').props.accessibilityState.checked).toBe(true);
  await press('全部项目');
  await act(async () =>
    root.container.queryAll((n) => n.props.accessibilityLabel === '搜索项目')[0].props.onChangeText(' 日记 '),
  );
  const list = root.container.queryAll((n) => n.type === 'FlatList')[0];
  expect(list.props.data.map((item: { label: string }) => item.label)).toEqual(['写日记']);
  await act(async () => list.props.renderItem({ item: list.props.data[0] }).props.onPress());
  await press('返回环形选择');
  expect(names()).toEqual(first);
  await press('关闭项目选择');
  await press('关联项目，已选 3 项');
  expect(names()).toEqual(['阅读', '冥想', '写日记', '练琴', '喝水']);
  expect(button('写日记').props.accessibilityState.checked).toBe(true);
});

test('悬浮弹出菜单使用液态玻璃承载并可正常触发菜单项', async () => {
  const onPick = jest.fn();
  const menu = {
    anchorY: 120,
    anchorX: 24,
    anchorHeight: 44,
    items: [{ label: '从相册选', icon: 'photo' as const, onPress: onPick }],
  };
  useOverlayStore.setState({ menu });
  await act(async () => root.render(<MenuView menu={menu} />));

  const glass = root.container.queryAll((n) => n.type === 'GlassSurface' && n.props.variant === 'menu')[0];
  expect(glass).toBeDefined();

  const item = root.container.queryAll((n) => n.type === 'Pressable' && n.props.accessibilityRole === 'menuitem')[0];
  expect(item).toBeDefined();
  await act(async () => item.props.onPress());
  expect(onPick).toHaveBeenCalledTimes(1);
  expect(useOverlayStore.getState().menu).toBeNull();
});
