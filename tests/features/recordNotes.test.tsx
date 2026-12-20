import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.node';

import { historyCopy } from '@/copy/project';
import type { CheckinRecord, ProjectEntity } from '@/domain/types';
import { openDayRecords } from '@/features/detail/DayRecordsSheet';
import { deleteRecordWithUndo } from '@/features/history/recordActions';
import { openRecordDetail } from '@/features/history/RecordDetailSheet';
import { overlay } from '@/stores/overlayQueue';
import { CandyButton } from '@/ui/components/CandyButton';

const mockPress = jest.fn();
const mockDay = jest.fn();
const mockClose = jest.fn();
jest.mock('react-native', () => ({
  StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1 },
  View: ({ children }: { children: ReactNode }) => children,
  ScrollView: ({ children }: { children: ReactNode }) => children,
  useWindowDimensions: () => ({ width: 393, height: 852 }),
  Pressable: ({ children, onPress }: { children: ReactNode; onPress: () => void }) => {
    mockPress(onPress);
    return children;
  },
}));
jest.mock('@/features/common/useLiveQuery', () => ({ useLiveQuery: () => mockDay() }));
jest.mock('@/features/history/recordActions', () => ({
  recordTimeLabel: () => '10:00',
  recordSummary: () => '1 次 · 手动',
  deleteRecordWithUndo: jest.fn(),
}));
jest.mock('@/features/today/checkInFlow', () => ({}));
jest.mock('@/features/today/AmountSheet', () => ({ openAmount: jest.fn() }));
jest.mock('@/features/today/NoteSheet', () => ({ openNoteSheet: jest.fn() }));
jest.mock('@/services/checkinService', () => ({}));
jest.mock('@/services/healthWaterService', () => ({ healthWaterService: { day: () => null } }));
jest.mock('@/services/queries', () => ({}));
jest.mock('@/stores/overlayQueue', () => ({ overlay: { openSheet: jest.fn(), confirm: jest.fn() } }));
jest.mock('@/ui/theme/ThemeProvider', () => ({ useTheme: () => ({ colors: {} }) }));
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
  SketchBox: ({ children }: { children: ReactNode }) => children,
  SketchButton: ({ label }: { label: string }) => label,
  SketchChevron: () => null,
  SketchChip: ({ label }: { label: string }) => label,
  SketchUnderline: () => null,
  useSketchPalette: () => ({ cardFill: '#FFFBF2', ink: '#ccc', inkSoft: '#ddd' }),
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
