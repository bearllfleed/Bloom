import { createNestClient } from '@/services/dazi/nestClient';
import { resolveNestConfig } from '@/services/dazi/nestConfig';
import { NestTransportError, postNestCommand } from '@/services/dazi/nestTransport';

jest.mock('@/platform/appVariant', () => ({
  appVariant: 'development',
  isDevToolsEnabled: true,
}));

jest.mock('@/platform/kv', () => ({
  kv: {
    getString: jest.fn(() => null),
    setString: jest.fn(),
    getJSON: jest.fn(() => null),
    setJSON: jest.fn(),
    remove: jest.fn(),
  },
}));

jest.mock('expo-sqlite', () => ({ openDatabaseSync: jest.fn(), deleteDatabaseSync: jest.fn() }));
jest.mock('expo-crypto', () => ({
  getRandomValues: (bytes: Uint8Array) => globalThis.crypto.getRandomValues(bytes),
}));

jest.mock('@/platform/logger', () => ({
  createLogger: () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }),
}));

describe('搭子小窝 V2 连接门控、传输层与不可变订阅', () => {
  const originalUrl = process.env.EXPO_PUBLIC_DAZI_URL;
  const appVariantMock = jest.requireMock('@/platform/appVariant');

  afterEach(() => {
    process.env.EXPO_PUBLIC_DAZI_URL = originalUrl;
    appVariantMock.appVariant = 'development';
  });

  it('沿用 resolveDaziConfig 门控并仅切换至 /v2/dazi', () => {
    delete process.env.EXPO_PUBLIC_DAZI_URL;
    expect(resolveNestConfig().configured).toBe(false);

    expect(resolveNestConfig('https://dazi.bloom.test///')).toEqual({
      configured: true,
      endpoint: 'https://dazi.bloom.test/v2/dazi',
    });
    expect(resolveNestConfig('http://127.0.0.1:8787')).toEqual({
      configured: true,
      endpoint: 'http://127.0.0.1:8787/v2/dazi',
    });
    expect(resolveNestConfig('http://localhost:8787/')).toEqual({
      configured: true,
      endpoint: 'http://localhost:8787/v2/dazi',
    });
    expect(resolveNestConfig('http://10.0.2.2:8080')).toEqual({
      configured: true,
      endpoint: 'http://10.0.2.2:8080/v2/dazi',
    });

    expect(resolveNestConfig('http://192.168.1.10:8080').configured).toBe(false);
    expect(resolveNestConfig('https://user:pass@dazi.bloom.test').configured).toBe(false);

    appVariantMock.appVariant = 'production';
    expect(resolveNestConfig('https://dazi.bloom.test').configured).toBe(false);
  });

  it('模块导入与 subscribe 不触发数据库或联网；getState 不可变且兼容 useSyncExternalStore', async () => {
    const openSpy = jest.fn();
    const fetchSpy = jest.fn();
    const subscribeEventsSpy = jest.fn(() => jest.fn());
    const subscribeClockSpy = jest.fn(() => jest.fn());
    const subscribeAppSpy = jest.fn(() => jest.fn());

    const client = createNestClient({
      resolveConfig: () => ({ configured: true, endpoint: 'https://dazi.test/v2/dazi' }),
      storage: { open: openSpy, remove: jest.fn() },
      fetchImpl: fetchSpy,
      subscribeEvents: subscribeEventsSpy,
      subscribeClock: subscribeClockSpy,
      subscribeAppState: subscribeAppSpy,
    });

    expect(openSpy).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(subscribeEventsSpy).not.toHaveBeenCalled();
    expect(subscribeClockSpy).not.toHaveBeenCalled();
    expect(subscribeAppSpy).not.toHaveBeenCalled();

    const listener = jest.fn();
    const unsub = client.subscribe(listener);
    expect(openSpy).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();

    const s1 = client.getState();
    const s2 = client.getState();
    expect(s1).toBe(s2);
    expect(s1.connected).toBe(false);
    expect(Object.isFrozen(s1)).toBe(true);
    expect(Object.isFrozen(s1.nests)).toBe(true);
    expect(Object.isFrozen(s1.bindings)).toBe(true);
    (s1 as { connected: boolean }).connected = true;
    expect(s1.connected).toBe(false);

    unsub();
    expect(listener).not.toHaveBeenCalled();

    await expect(client.connect('   ')).rejects.toThrow('身份码');
    await expect(client.refresh()).rejects.toThrow('连接');
    await expect(client.send({ type: 'list' })).rejects.toThrow('连接');
    await expect(client.publish('n1', [{ projectId: 'p1', visibility: 'percent' }])).rejects.toThrow('连接');
    await expect(client.setVisibility('n1', 'r1', 'percent')).rejects.toThrow('连接');
    await expect(client.unshare('n1', 'r1')).rejects.toThrow('连接');
  });

  it('传输层不反射身份码与邀请码，错误全部转为可读中文并区分错误类型', async () => {
    const authToken = 'secret_bearer_token_123';
    const inviteToken = 'secret_invite_code_456';

    await expect(
      postNestCommand(
        'https://dazi.test/v2/dazi',
        authToken,
        'req-1',
        { type: 'preview', token: inviteToken },
        async () =>
          ({
            ok: false,
            status: 401,
            json: async () => ({ error: `bad ${authToken}` }),
          }) as Response,
      ),
    ).rejects.toMatchObject({
      name: 'NestTransportError',
      kind: 'auth',
      status: 401,
    });

    let capturedErr: unknown;
    try {
      await postNestCommand(
        'https://dazi.test/v2/dazi',
        authToken,
        'req-2',
        { type: 'join', token: inviteToken, alias: '小满' },
        async () =>
          ({
            ok: false,
            status: 410,
            json: async () => ({ error: `expired ${inviteToken}` }),
          }) as Response,
      );
    } catch (err) {
      capturedErr = err;
    }
    expect(capturedErr).toBeInstanceOf(NestTransportError);
    const goneErr = capturedErr as NestTransportError;
    expect(goneErr.kind).toBe('gone');
    expect(goneErr.message).not.toContain(inviteToken);
    expect(goneErr.message).not.toContain(authToken);
    expect(goneErr.message).toContain('邀请');

    await expect(
      postNestCommand(
        'https://dazi.test/v2/dazi',
        authToken,
        'req-3',
        { type: 'list' },
        async () =>
          ({
            ok: false,
            status: 403,
            json: async () => ({ error: '同一个项目分享到多个小窝需要 Pro 权益' }),
          }) as Response,
      ),
    ).rejects.toMatchObject({
      kind: 'forbidden',
      message: '同一个项目分享到多个小窝需要 Pro 权益',
    });

    await expect(
      postNestCommand(
        'https://dazi.test/v2/dazi',
        authToken,
        'req-4',
        { type: 'list' },
        async () =>
          ({
            ok: true,
            status: 200,
            json: async () => ({ subject: 's1' }),
          }) as Response,
      ),
    ).rejects.toMatchObject({
      kind: 'server',
      message: '搭子服务返回格式异常，请稍后重试',
    });

    await expect(
      postNestCommand('https://dazi.test/v2/dazi', authToken, 'req-5', { type: 'list' }, async () => {
        throw new TypeError('Network request failed');
      }),
    ).rejects.toMatchObject({
      kind: 'network',
    });
  });

  it('send 客户端参数校验拒绝非法团队名、宠物名、代称和鼓励语', async () => {
    const client = createNestClient({
      resolveConfig: () => ({ configured: true, endpoint: 'https://dazi.test/v2/dazi' }),
      storage: {
        open: () =>
          ({
            execSync: () => {},
            runSync: () => ({ changes: 1 }),
            getFirstSync: () => null,
            getAllSync: () => [],
            withTransactionSync: (t: () => void) => t(),
            closeSync: () => {},
          }) as never,
        remove: jest.fn(),
      },
      subscribeEvents: () => () => {},
      subscribeClock: () => () => {},
      subscribeAppState: () => () => {},
      readDatasetKey: () => 'ds-1',
      ensureDatasetKey: () => 'ds-1',
      fetchImpl: async () =>
        ({
          ok: true,
          status: 200,
          json: async () => ({
            subject: 'sub-1',
            pro: false,
            allowReminders: true,
            nests: [],
            ownKeys: [],
          }),
        }) as Response,
    });

    await client.connect('token-1');

    await expect(
      client.send({ type: 'create', alias: '不存在' as never, name: '小窝', pet: 'cat', petName: '饭团' }),
    ).rejects.toThrow('代称');
    await expect(
      client.send({
        type: 'create',
        alias: '小满',
        name: '超过十二个字的小窝名字一定不行',
        pet: 'cat',
        petName: '饭团',
      }),
    ).rejects.toThrow('12');
    await expect(
      client.send({ type: 'create', alias: '小满', name: '小窝', pet: 'cat', petName: '超过八个字的宠物名' }),
    ).rejects.toThrow('8');
    await expect(
      client.send({
        type: 'react',
        nestId: 'n1',
        rowId: 'r1',
        memberId: 'm1',
        reaction: 'encourage',
        phrase: 99,
      }),
    ).rejects.toThrow('鼓励语');
  });
});
