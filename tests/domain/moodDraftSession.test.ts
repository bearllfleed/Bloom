/**
 * 心情编辑会话：两秒自动保存、切后台、恢复、保存或放弃后清除。
 * 只验证领域会话；KV 与数据库接线由 moodService 测试覆盖。
 */
import { editSession, type MoodContent } from '@/domain/mood';

function makeStorage() {
  const store = new Map<string, MoodContent>();
  return {
    store,
    read: (key: string) => store.get(key) ?? null,
    write: (key: string, draft: MoodContent) => store.set(key, draft),
    remove: (key: string) => store.delete(key),
  };
}

describe('心情编辑会话', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('停止输入两秒后写入草稿，恢复时标记接着上次写', () => {
    const storage = makeStorage();
    const session = editSession({
      date: '2026-11-22',
      moodId: 'm1',
      original: null,
      ...storage,
    });
    expect(session.restore()).toEqual({ draft: null, resumed: false });

    session.update({ face: 'happy', text: '写到一半', photos: [], projectIds: ['p1'] });
    jest.advanceTimersByTime(1999);
    expect(storage.store.size).toBe(0);
    jest.advanceTimersByTime(1);
    expect(storage.store.size).toBe(1);

    const reopened = editSession({
      date: '2026-11-22',
      moodId: 'm1',
      original: null,
      ...storage,
    });
    expect(reopened.restore()).toEqual({
      draft: { face: 'happy', text: '写到一半', photos: [], projectIds: ['p1'] },
      resumed: true,
    });
    session.dispose();
    reopened.dispose();
  });

  it('切后台立即保存；保存或放弃后清除草稿并取消计时', () => {
    const storage = makeStorage();
    const session = editSession({ date: '2026-11-22', moodId: null, original: null, ...storage });
    session.update({ face: 'calm', text: '', photos: [], projectIds: [] });
    session.background();
    expect(storage.store.size).toBe(1);
    expect(storage.store.get([...storage.store.keys()][0])).toEqual({
      face: 'calm',
      text: '',
      photos: [],
      projectIds: [],
    });

    session.update({ face: 'happy', text: '', photos: [], projectIds: [] });
    session.saved();
    jest.advanceTimersByTime(4000);
    expect(storage.store.size).toBe(0);

    session.update({ face: 'sad', text: '', photos: [], projectIds: [] });
    session.background();
    expect(storage.store.size).toBe(1);
    session.discard();
    expect(storage.store.size).toBe(0);
    session.dispose();
  });

  it('空白内容不会写成草稿，日期或心情 id 不同则互不覆盖', () => {
    const storage = makeStorage();
    const empty = editSession({ date: '2026-11-22', moodId: 'm1', original: null, ...storage });
    empty.update({ face: null, text: '  \n ', photos: [], projectIds: ['p1'] });
    empty.background();
    expect(storage.store.size).toBe(0);

    const editing = editSession({ date: '2026-11-22', moodId: 'm1', original: null, ...storage });
    editing.update({ face: 'happy', text: '编辑旧心情', photos: [], projectIds: ['p1'] });
    editing.background();
    const fresh = editSession({ date: '2026-11-22', moodId: null, original: null, ...storage });
    fresh.update({ face: 'calm', text: '新写当天', photos: [], projectIds: [] });
    fresh.background();
    expect(storage.store.size).toBe(2);
    expect(fresh.restore().draft?.text).toBe('新写当天');
    empty.dispose();
    editing.dispose();
    fresh.dispose();
  });
});
