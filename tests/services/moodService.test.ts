/**
 * 心情服务：保存前规范化、照片替换后清理孤立文件、删除时一并清理、发 moodChanged。
 */
import { moodService } from '@/services/moodService';

const mockRepo = jest.requireMock('@/data/repositories/moodRepo').moodRepo;
const mockEmit = jest.fn();
const mockRemove = jest.fn();
const mockClearDraft = jest.fn();
const mockReadDraft = jest.fn();
const mockWriteDraft = jest.fn();
const mockProject = jest.fn();

jest.mock('@/data/repositories/moodRepo', () => ({
  moodRepo: {
    getById: jest.fn(),
    list: jest.fn(),
    recentThrough: jest.fn(),
    count: jest.fn(),
    listForProject: jest.fn(),
    getForDate: jest.fn(),
    save: jest.fn(),
    delete: jest.fn(),
  },
}));
jest.mock('@/data/repositories/projectRepo', () => ({
  projectRepo: { namesById: (ids: string[]) => new Map(ids.map((id) => [id, mockProject(id)?.name])) },
}));
jest.mock('@/platform/media', () => ({ media: { remove: (...args: unknown[]) => mockRemove(...args) } }));
jest.mock('@/platform/kv', () => ({
  kv: {
    getJSON: (...args: unknown[]) => mockReadDraft(...args),
    setJSON: (...args: unknown[]) => mockWriteDraft(...args),
    remove: (...args: unknown[]) => mockClearDraft(...args),
  },
}));
jest.mock('@/platform/clock', () => ({ clock: { now: () => 1000, today: () => '2026-11-22' } }));
jest.mock('@/stores/dataVersion', () => ({ getDataRevisions: () => ({ moods: 0 }) }));
jest.mock('@/services/events', () => ({ events: { emit: (...args: unknown[]) => mockEmit(...args) } }));

const saved = {
  id: 'm1',
  date: '2026-11-22',
  face: 'happy' as const,
  text: '今天很好',
  createdAt: 1,
  updatedAt: 1,
  photos: [{ id: 'a', fileName: 'a.jpg', width: 1200, height: 800 }],
  projects: [{ projectId: 'p1', projectNameSnapshot: '早睡' }],
};

describe('心情服务', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockProject.mockImplementation((id: string) =>
      id === 'p1' ? { name: '早睡' } : id === 'p2' ? { name: '跑步' } : null,
    );
    mockRemove.mockReset();
    mockClearDraft.mockReset();
    mockReadDraft.mockReset();
    mockWriteDraft.mockReset();
  });

  it('今天单列，跨日后原来的今天移入最近七篇', () => {
    const rows = Array.from({ length: 8 }, (_, i) => ({ ...saved, id: String(i), date: '2026-11-' + (22 - i) }));
    mockRepo.recentThrough.mockReturnValue(rows);
    expect(moodService.recent('2026-11-22')).toEqual({ todayMood: rows[0], recent: rows.slice(1) });
    expect(moodService.recent('2026-11-23')).toEqual({ todayMood: null, recent: rows.slice(0, 7) });
    expect(mockRepo.recentThrough).toHaveBeenLastCalledWith('2026-11-23', 8);
  });

  it('空白文字不可保存，也不触碰数据库', () => {
    expect(
      moodService.saveDraft({ date: '2026-11-22', projectIds: ['p1'], face: null, text: '  \n ', photos: [] }),
    ).toBeNull();
    expect(mockRepo.save).not.toHaveBeenCalled();
  });

  it('按日期打开时，无记录才新建，否则带回原记录及照片和项目', () => {
    mockRepo.getForDate.mockReturnValueOnce(null).mockReturnValueOnce(saved);
    expect(moodService.resolveEditor(saved.date, null)).toEqual({ date: saved.date, saved: null });
    expect(moodService.resolveEditor(saved.date, null)).toEqual({ date: saved.date, saved });
    expect(mockRepo.getForDate).toHaveBeenCalledWith(saved.date);
  });

  it('从详情只编辑指定记录，失效链接不会转成新建', () => {
    mockRepo.getById.mockReturnValueOnce(saved).mockReturnValueOnce(null);
    expect(moodService.resolveEditor(null, saved.id)).toEqual({ date: saved.date, saved });
    expect(moodService.resolveEditor(saved.date, 'missing')).toBeNull();
    expect(mockRepo.getForDate).not.toHaveBeenCalled();
  });

  it('同日重复新建或编辑冲突不清草稿、不删照片、不发送保存事件', () => {
    mockRepo.getById.mockReturnValueOnce(saved);
    mockRepo.save.mockReturnValueOnce(null).mockReturnValueOnce(null);
    const input = { date: saved.date, projectIds: [], face: null, text: '修改', photos: [] };
    expect(moodService.saveDraft(input)).toBeNull();
    expect(moodService.saveDraft({ ...input, id: saved.id })).toBeNull();
    expect(mockClearDraft).not.toHaveBeenCalled();
    expect(mockRemove).not.toHaveBeenCalled();
    expect(mockEmit).not.toHaveBeenCalled();
  });

  it('保存前截断文字、附上多项目名快照，并删除被换掉的照片文件', () => {
    mockRepo.getById.mockReturnValue({ ...saved, photos: [{ ...saved.photos[0], id: 'old', fileName: 'old.jpg' }] });
    mockRepo.save.mockReturnValue(saved);
    const result = moodService.saveDraft({
      id: 'm1',
      date: '2026-11-22',
      projectIds: ['p1', 'p2', 'p1'],
      face: 'happy',
      text: `${'字'.repeat(499)}xy`,
      photos: saved.photos,
    });
    expect(result).toEqual(saved);
    expect(mockRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'm1',
        text: `${'字'.repeat(499)}x`,
        projects: [
          { projectId: 'p1', projectNameSnapshot: '早睡' },
          { projectId: 'p2', projectNameSnapshot: '跑步' },
        ],
      }),
    );
    expect(mockRemove).toHaveBeenCalledWith('old.jpg');
    expect(mockEmit).toHaveBeenCalledWith({ type: 'moodChanged', date: '2026-11-22', moodId: 'm1' });
  });

  it('保存成功后清除对应草稿，失败时保留草稿', () => {
    mockRepo.getById.mockReturnValue(null);
    mockRepo.save.mockReturnValue(saved);
    moodService.saveDraft({ date: '2026-11-22', projectIds: [], face: 'happy', text: '', photos: [] });
    expect(mockClearDraft).toHaveBeenCalledWith(expect.stringContaining('2026-11-22'));

    mockClearDraft.mockReset();
    mockRepo.save.mockImplementation(() => {
      throw new Error('写入失败');
    });
    expect(() =>
      moodService.saveDraft({ date: '2026-11-22', projectIds: [], face: 'happy', text: '', photos: [] }),
    ).toThrow('写入失败');
    expect(mockClearDraft).not.toHaveBeenCalled();
  });

  it('删除心情时同时删除数据库记录和全部照片文件', () => {
    mockRepo.getById.mockReturnValue(saved);
    expect(moodService.delete('m1')).toBe(true);
    expect(mockRepo.delete).toHaveBeenCalledWith('m1');
    expect(mockRemove).toHaveBeenCalledWith('a.jpg');
    expect(mockEmit).toHaveBeenCalledWith({ type: 'moodChanged', date: '2026-11-22', moodId: 'm1' });
    mockRepo.getById.mockReturnValue(null);
    expect(moodService.delete('missing')).toBe(false);
  });

  it('草稿以日期和心情 id 为键存成 JSON，保存或放弃时清除', () => {
    const draft = { face: 'calm' as const, text: '草稿', photos: [], projectIds: ['p1'] };
    moodService.saveLocalDraft('2026-11-22', null, draft);
    const key = mockWriteDraft.mock.calls[0][0] as string;
    expect(key).toContain('2026-11-22');
    mockReadDraft.mockReturnValue(draft);
    expect(moodService.readLocalDraft('2026-11-22', null)).toEqual(draft);
    moodService.clearLocalDraft('2026-11-22', null);
    expect(mockClearDraft).toHaveBeenCalledWith(key);
  });
});
