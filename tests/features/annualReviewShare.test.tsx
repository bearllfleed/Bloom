import { act, type ReactElement } from 'react';
import { createRoot } from 'test-renderer';

import { AnnualReviewSharePreview } from '@/features/stats/AnnualReviewSharePreview';

const mockCaptureRef = jest.fn();
const mockReleaseCapture = jest.fn();
const mockSave = jest.fn();
const mockShare = jest.fn();
const mockOpenSettings = jest.fn();
const mockToast = jest.fn();

jest.mock('react-native', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const View = React.forwardRef((props: Record<string, unknown>, ref) => {
    React.useImperativeHandle(ref, () => ({ nodeType: 1 }));
    return React.createElement('View', props, props.children as ReactElement);
  });
  View.displayName = 'MockView';
  return {
    View,
    Platform: { OS: 'ios' },
    Image: 'Image',
    PixelRatio: { get: () => 3 },
    StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1 },
  };
});

jest.mock('react-native-view-shot', () => ({
  captureRef: (...args: unknown[]) => mockCaptureRef(...args),
  releaseCapture: (...args: unknown[]) => mockReleaseCapture(...args),
}));

jest.mock('@/platform/annualReviewImages', () => ({
  annualReviewImages: {
    save: (...args: unknown[]) => mockSave(...args),
    share: (...args: unknown[]) => mockShare(...args),
    openSettings: (...args: unknown[]) => mockOpenSettings(...args),
  },
}));

jest.mock('@/stores/overlayQueue', () => ({
  overlay: { toast: (...args: unknown[]) => mockToast(...args) },
}));

jest.mock('@/ui/components/AppText', () => ({ AppText: 'AppText' }));
jest.mock('@/ui/components/CandyButton', () => ({ CandyButton: 'CandyButton' }));
jest.mock('@/ui/components/TopBar', () => ({ RoundIconButton: 'RoundIconButton' }));
jest.mock('@/ui/windowJournal/SproutMark', () => ({ SproutMark: 'SproutMark' }));

function button(root: ReturnType<typeof createRoot>, label: string) {
  return root.container.queryAll((node) => node.type === 'CandyButton').find((node) => node.props.label === label);
}

function text(root: ReturnType<typeof createRoot>) {
  return root.container
    .queryAll((node) => node.type === 'AppText')
    .map((node) =>
      Array.isArray(node.props.children) ? node.props.children.join('') : String(node.props.children ?? ''),
    )
    .join('\n');
}

async function layoutPreview(width = 350, height = 560) {
  const stage = root.container.queryAll((node) => node.type === 'View' && !!node.props.onLayout)[0];
  await act(async () => stage.props.onLayout({ nativeEvent: { layout: { width, height } } }));
}

function illustration() {
  return root.container.queryAll((node) => node.type === 'Image' && !!node.props.onLoad)[0];
}

async function renderPoster() {
  await layoutPreview();
  await act(async () => {
    illustration().props.onLoad();
  });
}

let root: ReturnType<typeof createRoot>;
let originalRequestAnimationFrame: typeof requestAnimationFrame;

beforeEach(() => {
  jest.clearAllMocks();
  root = createRoot();
  mockCaptureRef.mockResolvedValue('file:///annual-review.png');
  mockSave.mockResolvedValue('saved');
  mockShare.mockResolvedValue(undefined);
  mockOpenSettings.mockResolvedValue(undefined);
  originalRequestAnimationFrame = global.requestAnimationFrame;
  global.requestAnimationFrame = ((callback: FrameRequestCallback) => {
    callback(0);
    return 1;
  }) as typeof requestAnimationFrame;
});

afterEach(async () => {
  await act(async () => root.unmount());
  global.requestAnimationFrame = originalRequestAnimationFrame;
});

test('年度回顾先生成 PNG 图片预览，再保存和分享同一文件', async () => {
  await act(async () =>
    root.render(
      <AnnualReviewSharePreview year={2026} days={128} perfectDays={42} excludesHealth={false} onClose={jest.fn()} />,
    ),
  );

  await layoutPreview(320, 400);
  expect(mockCaptureRef).not.toHaveBeenCalled();
  expect(button(root, '保存图片')?.props.disabled).toBe(true);
  expect(text(root)).not.toContain('预览、保存和分享');
  expect(text(root)).not.toContain('图片只包含');
  const frame = root.container.queryAll((node) => node.props.accessibilityRole === 'image')[0];
  expect(frame.props.style).toContainEqual({ transform: [{ scale: 400 / 640 }] });
  await act(async () => {
    illustration().props.onLoad();
  });

  expect(mockCaptureRef).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({ format: 'png', result: 'tmpfile', width: 360, height: 640 }),
  );
  expect(root.container.queryAll((node) => node.type === 'Image')[0]?.props).toEqual(
    expect.objectContaining({ source: { uri: 'file:///annual-review.png' } }),
  );

  await act(async () => button(root, '保存图片')?.props.onPress());
  await act(async () => button(root, '分享图片')?.props.onPress());

  expect(mockSave).toHaveBeenCalledWith('file:///annual-review.png');
  expect(mockShare).toHaveBeenCalledWith('file:///annual-review.png');
  expect(mockToast).toHaveBeenCalledWith('年度回顾已保存到相册');
  await layoutPreview(280, 530);
  expect(mockCaptureRef).toHaveBeenCalledTimes(1);
});

test('分享图片只展示安全汇总，排除健康数据时明确提示重新统计', async () => {
  await act(async () =>
    root.render(<AnnualReviewSharePreview year={2026} days={8} perfectDays={3} excludesHealth onClose={jest.fn()} />),
  );

  await layoutPreview();
  const content = text(root);
  expect(content).toContain('2026');
  expect(root.container.queryAll((node) => node.type === 'SproutMark')).toHaveLength(1);
  expect(content).toContain('打卡日');
  expect(content).toContain('完美日');
  expect(content).toContain('已排除健康关联项目并重新统计');
  expect(content).not.toContain('不含项目名称、心情、照片或备注');
  expect(content).not.toContain('喝水');
  expect(content).not.toContain('健康数据');
});

test('插画加载失败时阻止导出，重新生成后才可以分享', async () => {
  await act(async () =>
    root.render(
      <AnnualReviewSharePreview year={2026} days={1} perfectDays={0} excludesHealth={false} onClose={jest.fn()} />,
    ),
  );
  await layoutPreview();
  await act(async () => illustration().props.onError());
  expect(mockCaptureRef).not.toHaveBeenCalled();
  expect(button(root, '分享图片')?.props.disabled).toBe(true);
  await act(async () => button(root, '重新生成')?.props.onPress());
  await act(async () => {
    illustration().props.onLoad();
  });
  expect(mockCaptureRef).toHaveBeenCalledTimes(1);
  expect(button(root, '分享图片')?.props.disabled).toBe(false);
});

test('相册权限被拒绝时提供打开设置入口', async () => {
  mockSave.mockResolvedValue('permission-denied');
  await act(async () =>
    root.render(
      <AnnualReviewSharePreview year={2026} days={8} perfectDays={3} excludesHealth={false} onClose={jest.fn()} />,
    ),
  );
  await renderPoster();
  await act(async () => button(root, '保存图片')?.props.onPress());

  expect(mockToast).toHaveBeenCalledWith(
    '需要照片权限才能保存',
    expect.objectContaining({ actionLabel: '打开设置', onAction: expect.any(Function) }),
  );
  const options = mockToast.mock.calls.at(-1)?.[1] as { onAction?: () => void };
  options.onAction?.();
  expect(mockOpenSettings).toHaveBeenCalledTimes(1);
});

test('原生相册模块缺失时展示更新提示', async () => {
  mockSave.mockRejectedValue(new Error('当前版本缺少相册模块，请更新应用后重试'));
  await act(async () =>
    root.render(
      <AnnualReviewSharePreview year={2026} days={8} perfectDays={3} excludesHealth={false} onClose={jest.fn()} />,
    ),
  );
  await renderPoster();
  await act(async () => button(root, '保存图片')?.props.onPress());

  expect(mockToast).toHaveBeenCalledWith('当前版本缺少相册模块，请更新应用后重试');
});
