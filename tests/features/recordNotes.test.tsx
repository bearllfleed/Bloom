import { act, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.node';
import { createRoot } from 'test-renderer';

import { historyCopy } from '@/copy/project';
import type { CheckinRecord, ProjectEntity } from '@/domain/types';
import {
  formatAmountWithCommas,
  formatDurationDisplay,
  groupConsecutiveRecords,
  openDayRecords,
} from '@/features/detail/DayRecordsSheet';
import { deleteRecordWithUndo } from '@/features/history/recordActions';
import { openRecordDetail } from '@/features/history/RecordDetailSheet';
import { openAmount } from '@/features/today/AmountSheet';
import { overlay } from '@/stores/overlayQueue';
import { CandyButton } from '@/ui/components/CandyButton';

const mockPress = jest.fn();
const mockDay = jest.fn();
const mockClose = jest.fn();
const mockCheckInWithFeedback = jest.fn();
jest.mock('react-native', () => ({
  StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1 },
  View: ({ children }: { children: ReactNode }) => children,
  ScrollView: ({ children }: { children: ReactNode }) => children,
  useWindowDimensions: () => ({ width: 393, height: 852 }),
  Pressable: ({
    children,
    onPress,
    accessibilityLabel,
  }: {
    children: ReactNode;
    onPress: () => void;
    accessibilityLabel?: string;
  }) => {
    mockPress(onPress, accessibilityLabel);
    return children;
  },
}));
jest.mock('react-native-svg', () => ({
  __esModule: true,
  default: ({ children }: { children?: ReactNode }) => children ?? null,
  Defs: ({ children }: { children?: ReactNode }) => children ?? null,
  LinearGradient: ({ children }: { children?: ReactNode }) => children ?? null,
  Rect: () => null,
  Stop: () => null,
}));
jest.mock('@/platform/clock', () => ({ clock: { today: () => '2026-12-22' } }));
jest.mock('@/features/common/useLiveQuery', () => ({ useLiveQuery: () => mockDay() }));
jest.mock('@/features/history/recordActions', () => ({
  recordTimeLabel: (r: CheckinRecord) => (r.checkedAt === 2 ? '20:35' : r.checkedAt === 3 ? '20:36' : '10:00'),
  recordSummary: () => '1 次 · 手动',
  deleteRecordWithUndo: jest.fn(),
}));
jest.mock('@/features/today/checkInFlow', () => ({
  checkInWithFeedback: (...args: unknown[]) => mockCheckInWithFeedback(...args),
}));
jest.mock('@/features/today/AmountSheet', () => ({ openAmount: jest.fn() }));
jest.mock('@/features/today/NoteSheet', () => ({ openNoteSheet: jest.fn() }));
jest.mock('@/services/checkinService', () => ({}));
jest.mock('@/services/healthWaterService', () => ({ healthWaterService: { day: () => null } }));
jest.mock('@/services/queries', () => ({}));
jest.mock('@/stores/overlayQueue', () => ({ overlay: { openSheet: jest.fn(), confirm: jest.fn() } }));
jest.mock('@/ui/theme/ThemeProvider', () => ({ useTheme: () => ({ scheme: 'dark', colors: {} }) }));
jest.mock('@/ui/components/AppText', () => ({ AppText: ({ children }: { children: ReactNode }) => children }));
jest.mock('@/ui/components/SwipeToDelete', () => ({
  SwipeToDelete: ({ children }: { children: ReactNode }) => children,
}));
jest.mock('@/ui/components/CandyButton', () => ({ CandyButton: jest.fn(({ label }: { label: string }) => label) }));
jest.mock('@/ui/components/KeyboardForm', () => ({
  KeyboardScrollView: ({ children }: { children: ReactNode }) => children,
}));
jest.mock('@/ui/components/TextField', () => ({
  TextField: ({ placeholder }: { placeholder: string }) => placeholder,
}));
jest.mock('@/ui/components/SheetTitle', () => ({ SheetTitle: () => null }));
jest.mock('@/ui/components/ProjectBadge', () => ({ ProjectBadge: () => null }));
jest.mock('@/ui/icons/Icon', () => ({ Icon: () => null }));
jest.mock('@/ui/windowJournal/SketchPrimitives', () => ({
  SketchChevron: () => null,
  SketchChip: ({ label }: { label: string }) => label,
}));

function renderSheets(noteEnabled: boolean, note: string | null) {
  jest.clearAllMocks();
  const project = { id: 'p1', name: '运动', noteEnabled } as ProjectEntity;
  const record: CheckinRecord = {
    id: 'c1',
    projectId: project.id,
    date: '2026-12-12',
    checkedAt: 1,
    createdAt: 1,
    source: 'app',
    note,
  };
  mockDay.mockReturnValue({
    project,
    records: [record],
    state: { rule: { kind: 'daily' }, count: 1, target: 1, tapAction: 'menu' },
  });
  openDayRecords(project.id, record.date);
  openRecordDetail(record, project);
  return jest.mocked(overlay.openSheet).mock.calls.map(([render]) => renderToStaticMarkup(render(mockClose)));
}

it.each([null, '跑了五公里'])('日历和历史记录只读展示已有备注且不展示成绩编辑入口：%s', (note) => {
  const [day, detail] = renderSheets(false, note);
  expect(day).toContain('10:00');
  expect(mockPress).not.toHaveBeenCalled();
  expect(detail).toContain(historyCopy.deleteRecord);
  expect(detail).not.toContain(historyCopy.saveNote);
  for (const sheet of [day, detail]) {
    expect(sheet).not.toContain(historyCopy.notePlaceholder);
    if (note) expect(sheet).toContain(note);
  }
});

it('老项目即使历史库中 noteEnabled=true，也只读展示旧备注而不提供新建/编辑成绩入口', () => {
  const [day, detail] = renderSheets(true, '旧的打卡备注');
  expect(day).toContain('旧的打卡备注');
  expect(day).not.toContain(historyCopy.notePlaceholder);
  expect(mockPress).not.toHaveBeenCalled();
  expect(detail).toContain('旧的打卡备注');
  expect(detail).not.toContain(historyCopy.notePlaceholder);
  expect(detail).not.toContain(historyCopy.saveNote);
});

it.each([false, true])('详情删除等待确认后才关闭面板并删除对应记录：确认=%s', async (confirmed) => {
  renderSheets(true, '跑了五公里');
  jest.mocked(overlay.confirm).mockResolvedValueOnce(confirmed);
  const button = jest.mocked(CandyButton).mock.calls.find(([props]) => props.label === historyCopy.deleteRecord);
  const pending = button?.[0].onPress?.();
  expect(overlay.confirm).toHaveBeenCalledWith(
    expect.objectContaining({
      destructive: true,
      message: '「运动」 · 12月12日',
      confirmLabel: '删除',
      cancelLabel: '取消',
    }),
  );
  expect(mockClose).not.toHaveBeenCalled();
  expect(deleteRecordWithUndo).not.toHaveBeenCalled();
  await pending;
  expect(mockClose).toHaveBeenCalledTimes(confirmed ? 1 : 0);
  expect(deleteRecordWithUndo).toHaveBeenCalledTimes(confirmed ? 1 : 0);
  if (confirmed) expect(deleteRecordWithUndo).toHaveBeenCalledWith('c1');
});

it('时长与千分位格式化与年度回顾保持一致', () => {
  expect(formatDurationDisplay(0).full).toBe('0 秒');
  expect(formatDurationDisplay(30).full).toBe('30 秒');
  expect(formatDurationDisplay(900).full).toBe('15 分钟');
  expect(formatDurationDisplay(3600).full).toBe('1 小时');
  expect(formatDurationDisplay(4830).full).toBe('1 小时 20 分 30 秒');
  expect(formatAmountWithCommas(2000, { mode: 'amount', precision: 0 })).toBe('2,000');
  expect(formatAmountWithCommas(12505, { mode: 'amount', precision: 1 })).toBe('1,250.5');
});

it('同分钟连续 ≥ 4 笔无备注且同值同来源的记录才会合并分组', () => {
  const make = (id: string, checkedAt: number, valueMinor = 250, note: string | null = null): CheckinRecord => ({
    id,
    projectId: 'p1',
    date: '2026-12-22',
    checkedAt,
    createdAt: checkedAt,
    source: 'app',
    valueMinor,
    note,
  });
  const records = [
    make('a1', 2),
    make('a2', 2),
    make('a3', 2),
    make('a4', 2),
    make('b1', 2, 250, '有备注'),
    make('c1', 3),
    make('c2', 3),
    make('c3', 3),
  ];
  const grouped = groupConsecutiveRecords(records, (r) => (r.checkedAt === 2 ? '20:35' : '20:36'));
  expect(grouped.map((g) => (g.kind === 'group' ? `group:${g.records.length}` : g.record.id))).toEqual([
    'group:4',
    'b1',
    'c1',
    'c2',
    'c3',
  ]);
});

it('历史专注时长显示 30 秒、专注标识与补记时长按钮', () => {
  jest.clearAllMocks();
  const project = { id: 'p-dur', name: '运动', unit: '分钟', noteEnabled: false } as ProjectEntity;
  const record: CheckinRecord = {
    id: 'd1',
    projectId: project.id,
    date: '2026-12-20',
    checkedAt: 1,
    createdAt: 1,
    source: 'app',
    valueMinor: 30,
    sessionId: 'sess-1',
    note: null,
  };
  mockDay.mockReturnValue({
    project,
    records: [record],
    state: {
      rule: { kind: 'weeklyTimes', times: 60, measure: { mode: 'duration', precision: 0 } },
      count: 30,
      target: null,
      dayCompleted: false,
      tapAction: 'checkIn',
    },
  });
  openDayRecords(project.id, record.date);
  const html = renderToStaticMarkup(jest.mocked(overlay.openSheet).mock.calls[0]![0](mockClose));
  expect(html).toContain('30');
  expect(html).toContain('秒');
  expect(html).toContain('专注');
  expect(html).toContain('补录日期');
  expect(html).toContain('补记时长');
  expect(html).not.toContain('0.5 分钟');
  expect(html).not.toContain('再打一次');
});

it('按量记录提供 + 常用量 与 其他数值 双按钮，并支持合并/展开连续相同记录', async () => {
  jest.clearAllMocks();
  const project = { id: 'p-amt', name: 'Hello', unit: '毫升', noteEnabled: false } as ProjectEntity;
  const records: CheckinRecord[] = Array.from({ length: 8 }, (_, idx) => ({
    id: `r${idx}`,
    projectId: project.id,
    date: '2026-12-22',
    checkedAt: 2,
    createdAt: 2,
    source: 'app',
    valueMinor: 250,
    note: null,
  }));
  mockDay.mockReturnValue({
    project,
    records,
    state: {
      rule: { kind: 'daily', timesPerDay: 2000, measure: { mode: 'amount', precision: 0, quick: 250 } },
      count: 2000,
      target: 2000,
      dayCompleted: true,
      tapAction: 'menu',
    },
  });

  openDayRecords(project.id, '2026-12-22');
  const renderSheet = jest.mocked(overlay.openSheet).mock.calls[0]![0];
  const initialHtml = renderToStaticMarkup(renderSheet(mockClose));
  expect(initialHtml).toContain('+ 250 毫升');
  expect(initialHtml).toContain('其他数值');
  expect(initialHtml).toContain('已达标');
  expect(initialHtml).toContain('合并显示 ›');

  const quickBtn = jest.mocked(CandyButton).mock.calls.find(([props]) => props.label === '+ 250 毫升');
  const otherBtn = jest.mocked(CandyButton).mock.calls.find(([props]) => props.label === '其他数值');
  quickBtn?.[0].onPress?.();
  expect(mockCheckInWithFeedback).toHaveBeenCalledWith(project, '2026-12-22', undefined, 250);
  otherBtn?.[0].onPress?.();
  expect(mockClose).toHaveBeenCalledTimes(1);
  expect(openAmount).toHaveBeenCalledWith(
    expect.objectContaining({ project, date: '2026-12-22', total: 2000, recentValue: 250 }),
  );

  // 验证点击合并显示与展开全部交互
  const readText = (node: unknown): string => {
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(readText).join('');
    if (node && typeof node === 'object' && 'children' in node)
      return readText((node as { children: unknown }).children);
    if (node && typeof node === 'object' && 'text' in node) return readText((node as { text: unknown }).text);
    return '';
  };
  const findPressByLabel = (label: string) =>
    mockPress.mock.calls.find(([, accLabel]) => accLabel === label)?.[0] as (() => void) | undefined;

  mockPress.mockClear();
  const root = createRoot();
  await act(async () => root.render(renderSheet(mockClose)));
  const mergeHandler = findPressByLabel('合并显示相同记录');
  expect(mergeHandler).toBeDefined();
  expect(readText(root.container)).toContain('合并显示 ›');

  mockPress.mockClear();
  await act(async () => mergeHandler?.());
  const mergedText = readText(root.container);
  expect(mergedText).toContain('250 毫升 × 8');
  expect(mergedText).toContain('共 2,000');
  expect(mergedText).toContain('已合并 7 笔相同记录');
  expect(mergedText).toContain('展开全部 ›');

  const expandRowHandler = findPressByLabel('展开 20:35 的 8 笔相同记录');
  expect(expandRowHandler).toBeDefined();
  mockPress.mockClear();
  await act(async () => expandRowHandler?.());
  const expandedText = readText(root.container);
  expect(expandedText).toContain('合并显示 ›');
  expect(expandedText).not.toContain('250 毫升 × 8');

  const mergeAgainHandler = findPressByLabel('合并显示相同记录');
  expect(mergeAgainHandler).toBeDefined();
  mockPress.mockClear();
  await act(async () => mergeAgainHandler?.());
  expect(readText(root.container)).toContain('展开全部 ›');

  const expandAllHandler = findPressByLabel('展开全部记录');
  expect(expandAllHandler).toBeDefined();
  await act(async () => expandAllHandler?.());
  expect(readText(root.container)).toContain('合并显示 ›');

  await act(async () => root.unmount());
});
