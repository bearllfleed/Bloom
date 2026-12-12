import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.node';

import { historyCopy } from '@/copy/project';
import type { CheckinRecord, ProjectEntity } from '@/domain/types';
import { openDayRecords } from '@/features/detail/DayRecordsSheet';
import { openRecordDetail } from '@/features/history/RecordDetailSheet';
import { overlay } from '@/stores/overlayQueue';

const mockPress = jest.fn();
const mockDay = jest.fn();
jest.mock('react-native', () => ({
  StyleSheet: { create: (styles: unknown) => styles },
  View: ({ children }: { children: ReactNode }) => children,
  Pressable: ({ children, onPress }: { children: ReactNode; onPress: () => void }) => {
    mockPress(onPress);
    return children;
  },
}));
jest.mock('@/features/common/useLiveQuery', () => ({ useLiveQuery: () => mockDay() }));
jest.mock('@/features/history/recordActions', () => ({ recordTimeLabel: () => '10:00' }));
jest.mock('@/features/today/checkInFlow', () => ({}));
jest.mock('@/features/today/NoteSheet', () => ({ openNoteSheet: jest.fn() }));
jest.mock('@/services/checkinService', () => ({}));
jest.mock('@/services/queries', () => ({}));
jest.mock('@/stores/overlayQueue', () => ({ overlay: { openSheet: jest.fn() } }));
jest.mock('@/ui/theme/ThemeProvider', () => ({ useTheme: () => ({ colors: {} }) }));
jest.mock('@/ui/components/AppText', () => ({ AppText: ({ children }: { children: ReactNode }) => children }));
jest.mock('@/ui/components/SwipeToDelete', () => ({
  SwipeToDelete: ({ children }: { children: ReactNode }) => children,
}));
jest.mock('@/ui/components/CandyButton', () => ({ CandyButton: ({ label }: { label: string }) => label }));
jest.mock('@/ui/components/KeyboardForm', () => ({
  KeyboardScrollView: ({ children }: { children: ReactNode }) => children,
}));
jest.mock('@/ui/components/TextField', () => ({
  TextField: ({ placeholder }: { placeholder: string }) => placeholder,
}));
jest.mock('@/ui/components/SheetTitle', () => ({ SheetTitle: () => null }));
jest.mock('@/ui/components/ProjectBadge', () => ({ ProjectBadge: () => null }));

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
  return jest.mocked(overlay.openSheet).mock.calls.map(([render]) => renderToStaticMarkup(render(jest.fn())));
}

it.each([null, '跑了五公里'])('关闭成绩开关时日历和历史都只展示已有记录：%s', (note) => {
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

it('开启成绩开关时保留日历和历史的编辑入口', () => {
  const [day, detail] = renderSheets(true, null);
  expect(day).toContain(historyCopy.notePlaceholder);
  expect(mockPress).toHaveBeenCalledTimes(1);
  expect(detail).toContain(historyCopy.notePlaceholder);
  expect(detail).toContain(historyCopy.saveNote);
});
