import { randomBytes } from 'node:crypto';
import {
  closeSync,
  constants,
  existsSync,
  fchmodSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertLoopbackHost, startAccountServer } from './accountHttp';
import { seedSyntheticJiaYiFixture } from './accountOverviewFixtures';
import { AccountService, markDeliveryUnavailable } from './accountService';
import { openDaziDatabase } from './db';
import type { NestTier } from './nestService';

export type TestMailboxEntry = {
  deliveredAt: number;
  purpose: string;
  email: string;
  code: string;
};

export type TestLocalMailboxOptions = {
  enabled: boolean;
  filePath?: string;
  clock?: () => number;
};

export type TestLocalMailboxAdapter = {
  readonly enabled: boolean;
  readonly filePath: string | null;
  deliverCode: (email: string, code: string, purpose: string) => Promise<void>;
  readEntries: () => TestMailboxEntry[];
};

function defaultAccountDbPath(): string {
  return process.env.BLOOM_ACCOUNT_DB_PATH ?? join(tmpdir(), 'bloom-account-dev.sqlite');
}

function defaultMailboxFilePath(): string {
  return join(tmpdir(), 'bloom-account-test-mailbox.jsonl');
}

function getAllowedTempRoots(): string[] {
  const roots = new Set<string>();
  for (const candidate of [tmpdir(), '/tmp', '/private/tmp']) {
    const abs = resolve(candidate);
    roots.add(abs);
    try {
      roots.add(realpathSync(abs));
    } catch {
      // 忽略不存在的候选路径
    }
  }
  return [...roots];
}

function resolveParentRealPath(targetPath: string): string {
  const abs = resolve(targetPath);
  let cursor = dirname(abs);
  const missingSegments: string[] = [];
  while (!existsSync(cursor)) {
    const parent = dirname(cursor);
    if (parent === cursor) break;
    missingSegments.unshift(cursor.slice(parent.length).replace(/^[/\\]+/, ''));
    cursor = parent;
  }
  const realExisting = existsSync(cursor) ? realpathSync(cursor) : resolve(cursor);
  return resolve(realExisting, ...missingSegments);
}

function rejectIfSymlinkOrNonFile(targetPath: string, isFinalFile: boolean): void {
  let st;
  try {
    st = lstatSync(targetPath);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | undefined)?.code;
    if (code === 'ENOENT') return;
    throw err;
  }
  if (st.isSymbolicLink()) {
    throw new Error('测试专用本地邮箱禁止跟随符号链接');
  }
  if (isFinalFile && !st.isFile()) {
    throw new Error('测试邮箱路径不是普通文件');
  }
  if (!isFinalFile && !st.isDirectory()) {
    throw new Error('测试邮箱父目录路径无效');
  }
}

/**
 * 校验测试邮箱文件路径必须位于系统临时目录内，禁止写入仓库或静态公开目录，并禁止跟随符号链接。
 */
export function assertRestrictedTempFilePath(filePath: string): string {
  if (typeof filePath !== 'string' || filePath.trim().length === 0 || /[\u0000-\u001F\u007F]/.test(filePath)) {
    throw new Error('测试本地邮箱路径无效');
  }
  const absPath = resolve(filePath);
  rejectIfSymlinkOrNonFile(absPath, true);

  const realParent = resolveParentRealPath(absPath);
  const fileName = absPath.slice(dirname(absPath).length).replace(/^[/\\]+/, '');
  if (!fileName || fileName === '.' || fileName === '..') {
    throw new Error('测试本地邮箱文件名无效');
  }
  const normalizedTarget = join(realParent, fileName);
  const allowedRoots = getAllowedTempRoots();
  const inTemp = allowedRoots.some((root) => normalizedTarget === root || normalizedTarget.startsWith(`${root}${sep}`));
  if (!inTemp) {
    throw new Error('测试专用本地邮箱文件必须位于系统临时目录内（严禁写入仓库或公开目录）');
  }

  const matchedRoot = allowedRoots
    .filter((root) => absPath.startsWith(`${root}${sep}`))
    .sort((a, b) => b.length - a.length)[0];
  if (!matchedRoot) {
    throw new Error('测试专用本地邮箱路径必须位于系统临时目录内（严禁通过符号链接跳转）');
  }

  const relSegments = relative(matchedRoot, absPath).split(sep).filter(Boolean);
  let cursor = matchedRoot;
  for (let i = 0; i < relSegments.length; i += 1) {
    cursor = join(cursor, relSegments[i]!);
    rejectIfSymlinkOrNonFile(cursor, i === relSegments.length - 1);
  }

  return normalizedTarget;
}

/**
 * 明确测试专用的本地邮箱适配器：
 * - 必须显式开启（enabled: true），默认关闭；
 * - 仅允许写入系统临时目录内的 0600 受限文件，禁止跟随符号链接且写入前锁定 0600；
 * - 不提供任何 HTTP / 网络读取端点。
 */
export function createTestLocalMailboxAdapter(options: TestLocalMailboxOptions): TestLocalMailboxAdapter {
  if (!options.enabled) {
    return {
      enabled: false,
      filePath: null,
      deliverCode: markDeliveryUnavailable(async () => {
        throw new Error('测试专用本地邮箱未显式开启，拒绝写入验证码');
      }),
      readEntries() {
        return [];
      },
    };
  }

  const clock = options.clock ?? (() => Date.now());
  const safePath = assertRestrictedTempFilePath(options.filePath ?? defaultMailboxFilePath());
  mkdirSync(dirname(safePath), { recursive: true, mode: 0o700 });

  return {
    enabled: true,
    filePath: safePath,
    async deliverCode(email: string, code: string, purpose: string): Promise<void> {
      assertRestrictedTempFilePath(safePath);
      const entry: TestMailboxEntry = {
        deliveredAt: clock(),
        purpose,
        email,
        code,
      };
      const line = `${JSON.stringify(entry)}\n`;
      const flags = constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | (constants.O_NOFOLLOW ?? 0);
      const fd = openSync(safePath, flags, 0o600);
      try {
        const st = fstatSync(fd);
        if (!st.isFile()) {
          throw new Error('测试邮箱路径不是普通文件');
        }
        // 写入前锁定 0600 并复核，避免已存在过宽权限文件时先写入明文验证码。
        fchmodSync(fd, 0o600);
        const verified = fstatSync(fd);
        if ((verified.mode & 0o777) !== 0o600) {
          throw new Error('测试邮箱文件权限未能锁定为 0600');
        }
        writeSync(fd, line, undefined, 'utf8');
      } finally {
        closeSync(fd);
      }
    },
    readEntries(): TestMailboxEntry[] {
      let st;
      try {
        st = lstatSync(safePath);
      } catch (err) {
        const code = (err as NodeJS.ErrnoException | undefined)?.code;
        if (code === 'ENOENT') return [];
        throw err;
      }
      if (st.isSymbolicLink()) {
        throw new Error('测试专用本地邮箱禁止跟随符号链接');
      }
      if (!st.isFile()) {
        throw new Error('测试邮箱路径不是普通文件');
      }
      const fd = openSync(safePath, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
      let raw: string;
      try {
        const fdStat = fstatSync(fd);
        if (!fdStat.isFile()) {
          throw new Error('测试邮箱路径不是普通文件');
        }
        raw = readFileSync(fd, 'utf8');
      } finally {
        closeSync(fd);
      }
      return raw
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length > 0)
        .map((line) => JSON.parse(line) as TestMailboxEntry);
    },
  };
}

function readArgValue(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1) return undefined;
  const val = args[idx + 1];
  if (val === undefined || val.startsWith('--')) {
    throw new Error(`参数 ${flag} 缺少有效值`);
  }
  return val;
}

function isPersistentDbPath(dbPath: string): boolean {
  return dbPath !== ':memory:' && !dbPath.startsWith('file::memory:');
}

function resolveSecret(args: string[], dbPath: string): { secret: string; source: 'env' | 'arg' | 'ephemeral' } {
  const fromEnv = process.env.BLOOM_ACCOUNT_SECRET;
  const fromArg = readArgValue(args, '--secret');
  if (fromEnv && fromEnv.trim().length > 0) {
    return { secret: fromEnv.trim(), source: 'env' };
  }
  if (fromArg && fromArg.trim().length > 0) {
    return { secret: fromArg.trim(), source: 'arg' };
  }
  if (isPersistentDbPath(dbPath)) {
    throw new Error(
      '持久库必须使用稳定的签名密钥：请优先设置环境变量 BLOOM_ACCOUNT_SECRET（或联调时显式传入 --secret）',
    );
  }
  return { secret: randomBytes(32).toString('hex'), source: 'ephemeral' };
}

/** 仅供 dev 子命令使用，密钥和数据库始终成对存放在项目之外。 */
export function localDevStore(dir: string) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const folder = lstatSync(dir);
  if (!folder.isDirectory() || (folder.mode & 0o077) !== 0) {
    throw new Error('开发数据目录必须是当前用户的私有目录（0700）');
  }
  const dbPath = join(dir, 'account.sqlite');
  const keyPath = join(dir, 'account.key');
  if (!existsSync(keyPath)) {
    if (existsSync(dbPath)) throw new Error('开发库已存在但密钥缺失，请恢复原 account.key');
    writeFileSync(keyPath, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 });
  }
  const key = lstatSync(keyPath);
  if (!key.isFile() || (key.mode & 0o077) !== 0) throw new Error('开发密钥必须是私有文件（0600）');
  const secret = readFileSync(keyPath, 'utf8').trim();
  if (!/^[a-f0-9]{64}$/.test(secret)) throw new Error('开发密钥文件损坏，请恢复原 account.key');
  return { dbPath, secret, source: 'local' as const };
}

async function runDev() {
  if ((process.env.EXPO_PUBLIC_APP_VARIANT ?? 'development') !== 'development') {
    throw new Error('dazi:dev 仅用于 development 环境');
  }
  const url = new URL(process.env.EXPO_PUBLIC_BLOOM_ACCOUNT_URL || 'http://127.0.0.1:8788');
  if (url.protocol !== 'http:') throw new Error('本机开发服务需要 HTTP 地址');
  const host = url.hostname === '[::1]' ? '::1' : url.hostname;
  const allowLan = process.env.EXPO_PUBLIC_BLOOM_ALLOW_LAN_HTTP === '1';
  assertLoopbackHost(host, allowLan);
  const args = ['--host', host, '--port', url.port || '80', '--allow-test-mailbox'];
  if (allowLan) args.push('--allow-lan');
  await runServe(args, localDevStore(join(homedir(), '.local', 'share', 'bloom', 'dazi-dev')));
}

export function formatCliHelp(): string {
  return [
    'Bloom M2 独立账号与项目接续服务 CLI（仅限本机开发与联调，严禁公网部署）',
    '',
    '用法:',
    '  npm run dazi:dev  # 独立开发库，自动保存密钥，开启本地测试邮箱',
    '  BLOOM_ACCOUNT_SECRET=<stable-secret> npx tsx server/dazi/accountCli.ts serve [--db <path>] [--host 127.0.0.1] [--port 8788] [--allow-test-mailbox | --test-mailbox <tempPath>]',
    '  BLOOM_ACCOUNT_SECRET=<stable-secret> npx tsx server/dazi/accountCli.ts seed-fixture [--db <path>] [--alice-email <email>] [--bob-email <email>] [--alice-tier free|pro]',
    '',
    '说明:',
    '  - 持久库必须使用显式稳定签名密钥，优先读取环境变量 BLOOM_ACCOUNT_SECRET，其次读取 --secret；未提供时拒绝启动持久库。',
    '  - serve 仅监听回环地址（127.0.0.1 / ::1 / localhost），独立提供 POST /v3/account 与项目接续 POST /v3/dazi（不挂载 V2 路由）。',
    '  - 测试本地邮箱默认关闭（关闭时所有 requestCode 统一返回渠道不可用）；仅显式传入 --allow-test-mailbox 或 --test-mailbox <tempPath> 时写入系统临时目录 0600 受限文件，禁止跟随符号链接且严禁通过网络读码。',
    '  - seed-fixture 通过真实邮箱注册与 V2 NestService 域约束构建合成甲（饭团/豆包）与乙小窝夹具，不提供自报身份绑定旧窝通道。',
    '  - 服务运行期间严禁记录令牌、邮箱、验证码或请求正文。',
  ].join('\n');
}

async function runServe(args: string[], store?: ReturnType<typeof localDevStore>): Promise<void> {
  const dbPath = store?.dbPath ?? readArgValue(args, '--db') ?? defaultAccountDbPath();
  const host = readArgValue(args, '--host') ?? '127.0.0.1';
  const allowLan = args.includes('--allow-lan');
  const portRaw = readArgValue(args, '--port') ?? '8788';
  const port = Number(portRaw);

  assertLoopbackHost(host, allowLan);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error('端口号无效');
  }

  const mailboxArg = readArgValue(args, '--test-mailbox');
  const mailboxEnabled = args.includes('--allow-test-mailbox') || mailboxArg !== undefined;
  const mailbox = createTestLocalMailboxAdapter({
    enabled: mailboxEnabled,
    ...(mailboxArg !== undefined ? { filePath: mailboxArg } : {}),
  });

  const { secret, source } = store ?? resolveSecret(args, dbPath);

  const running = await startAccountServer({
    dbPath,
    host,
    allowLan,
    port,
    secret,
    deliverCode: mailbox.deliverCode,
  });

  console.log(`[account-dev] M2 账号与项目接续服务已启动: ${running.url}`);
  console.log(
    `[account-dev] 路由: POST ${running.url}/v3/account | POST ${running.url}/v3/dazi | POST ${running.url}/v3/nests`,
  );
  console.log(`[account-dev] 独立数据库: ${dbPath}`);
  console.log(
    `[account-dev] 签名密钥来源: ${
      source === 'local'
        ? '本机开发目录 account.key'
        : source === 'env'
          ? '环境变量 BLOOM_ACCOUNT_SECRET'
          : source === 'arg'
            ? '--secret 参数'
            : '进程临时密钥（仅内存库）'
    }`,
  );
  if (mailbox.enabled && mailbox.filePath) {
    console.log(`[account-dev] 测试专用本地邮箱已显式开启（受限临时文件 0600，仅本机读取）: ${mailbox.filePath}`);
  } else {
    console.log(
      '[account-dev] 测试专用本地邮箱默认关闭（requestCode 将统一返回渠道不可用；如需本机读码请显式传入 --allow-test-mailbox）。',
    );
  }
  console.log('[account-dev] 仅用于本机联调，不挂载 V2 路由，不记录敏感凭证。');

  const shutdown = async () => {
    await running.close();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

async function runSeedFixture(args: string[]): Promise<void> {
  const dbPath = readArgValue(args, '--db') ?? defaultAccountDbPath();
  const aliceEmail = readArgValue(args, '--alice-email') ?? 'jia-fixture@bloom.local';
  const bobEmail = readArgValue(args, '--bob-email') ?? 'yi-fixture@bloom.local';
  const tierArg = readArgValue(args, '--alice-tier') ?? 'pro';
  if (tierArg !== 'free' && tierArg !== 'pro') {
    throw new Error('--alice-tier 仅支持 free 或 pro');
  }
  const aliceTier: NestTier = tierArg;
  const keepOldSessions = !args.includes('--no-keep-sessions');
  const { secret } = resolveSecret(args, dbPath);

  if (dbPath !== ':memory:' && !dbPath.startsWith('file:')) {
    mkdirSync(dirname(dbPath), { recursive: true, mode: 0o700 });
  }

  const db = openDaziDatabase(dbPath);
  try {
    const capturedCodes = new Map<string, string>();
    const accountService = new AccountService(db, {
      secret,
      deliverCode: async (email, code) => {
        capturedCodes.set(email.trim().toLowerCase(), code);
      },
    });

    const fixture = await seedSyntheticJiaYiFixture({
      db,
      accountService,
      aliceEmail,
      bobEmail,
      aliceTier,
      keepOldSessions,
      readCapturedCode: (email) => {
        const key = email.trim().toLowerCase();
        const code = capturedCodes.get(key);
        if (!code) {
          throw new Error('未捕获到夹具注册验证码');
        }
        capturedCodes.delete(key);
        return code;
      },
    });

    console.log(
      JSON.stringify(
        {
          note: '合成甲乙小窝夹具已就绪，请通过 /v3/account 邮箱验证登录，禁止自报身份绑定旧窝',
          dbPath,
          serverDate: fixture.serverDate,
          alice: {
            subject: fixture.aliceAccount.subject,
            tier: fixture.aliceTier,
            oldDeviceActive: fixture.aliceOldSession !== null,
          },
          bob: {
            subject: fixture.bobAccount.subject,
            tier: fixture.bobAccount.tier,
            deviceActive: fixture.bobSession !== null,
          },
          nests: [
            { id: fixture.fantuanNestId, name: '饭团', pet: 'cat', waterRowId: fixture.fantuanWaterRowId },
            {
              id: fixture.doubaoNestId,
              name: '豆包',
              pet: 'dog',
              waterRowId: fixture.doubaoWaterRowId,
              sleepRowId: fixture.doubaoSleepRowId,
            },
          ],
        },
        null,
        2,
      ),
    );
  } finally {
    db.close();
  }
}

export async function main(argv = process.argv.slice(2)): Promise<void> {
  const [subcommand, ...rest] = argv;
  if (!subcommand || subcommand === '--help' || subcommand === '-h') {
    console.log(formatCliHelp());
    return;
  }
  if (subcommand === 'dev') {
    await runDev();
    return;
  }
  if (subcommand === 'serve') {
    await runServe(rest);
    return;
  }
  if (subcommand === 'seed-fixture') {
    await runSeedFixture(rest);
    return;
  }
  throw new Error(`未知子命令: ${subcommand}`);
}

function isDirectCliRun(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  const selfPath = fileURLToPath(import.meta.url);
  const absEntry = isAbsolute(entry) ? entry : resolve(entry);
  try {
    return realpathSync(selfPath) === realpathSync(absEntry);
  } catch {
    return resolve(selfPath) === absEntry;
  }
}

if (isDirectCliRun()) {
  main().catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[account-dev] 错误: ${message}`);
    process.exit(1);
  });
}
