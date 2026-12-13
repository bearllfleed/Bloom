import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDaziDatabase } from './db';
import { assertLoopbackHost, startDaziServer } from './http';
import { DaziService, type Tier } from './service';

function defaultDbPath(): string {
  return process.env.DAZI_DB_PATH ?? join(tmpdir(), 'bloom-dazi-dev.sqlite');
}

function readArgValue(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1) return undefined;
  return args[idx + 1];
}

function printHelp(): void {
  console.log(
    [
      'Bloom「搭子」本机开发验证服务 CLI（仅限内测与联调，严禁公网部署）',
      '',
      '用法:',
      '  npx tsx server/dazi/cli.ts serve [--db <path>] [--host 127.0.0.1] [--port 8787]',
      '  npx tsx server/dazi/cli.ts issue-user [--db <path>] [--pro]',
      '',
      '说明:',
      '  - serve 默认只监听 loopback（127.0.0.1），同时提供 /v2/dazi（搭子小窝）与兼容 /v1/dazi，默认库位于系统临时目录。',
      '  - issue-user 生成随机测试身份码，数据库仅存摘要：',
      '      * V2（/v2/dazi 搭子小窝）：免费与 Pro 均可建窝加窝（单账号最多 10 窝、单窝最多 8 人）；免费单项目限 1 窝，--pro 可跨窝复用同项目。',
      '      * V1（/v1/dazi 兼容旧版）：免费最多创建 1 队、每队 3 席；--pro 最多创建 5 队、每队 8 席。',
      '  - 服务运行期间不记录请求详情或明文令牌。',
    ].join('\n'),
  );
}

async function runServe(args: string[]): Promise<void> {
  const dbPath = readArgValue(args, '--db') ?? defaultDbPath();
  const host = readArgValue(args, '--host') ?? '127.0.0.1';
  const portRaw = readArgValue(args, '--port') ?? '8787';
  const port = Number(portRaw);

  assertLoopbackHost(host);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error('端口号无效');
  }

  const running = await startDaziServer({ host, port, dbPath });
  console.log(`[dazi-dev] 本机验证服务已启动: ${running.url}/v2/dazi (兼容 ${running.url}/v1/dazi)`);
  console.log(`[dazi-dev] 数据库: ${dbPath}`);
  console.log('[dazi-dev] 仅用于本机开发验证，不提供公网服务，不记录请求详情与明文令牌。');

  const shutdown = async () => {
    await running.close();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

function runIssueUser(args: string[]): void {
  const dbPath = readArgValue(args, '--db') ?? defaultDbPath();
  const tier: Tier = args.includes('--pro') ? 'pro' : 'free';

  const db = openDaziDatabase(dbPath);
  try {
    const service = new DaziService(db);
    const issued = service.issueIdentity(tier);
    const v1Limits =
      issued.tier === 'pro' ? { maxOwnedTeams: 5, maxCapacity: 8 } : { maxOwnedTeams: 1, maxCapacity: 3 };
    const v2Limits = {
      maxParticipatingNests: 10,
      maxNestMembers: 8,
      crossNestProjectReuse: issued.tier === 'pro',
    };
    console.log(
      JSON.stringify(
        {
          note: '仅限开发验证，请仅在客户端内存输入，勿写入仓库或日志',
          dbPath,
          subject: issued.subject,
          tier: issued.tier,
          limits: {
            ...v1Limits,
            v2: v2Limits,
            v1: v1Limits,
          },
          token: issued.token,
        },
        null,
        2,
      ),
    );
  } finally {
    db.close();
  }
}

async function main(): Promise<void> {
  const [subcommand, ...rest] = process.argv.slice(2);
  if (!subcommand || subcommand === '--help' || subcommand === '-h') {
    printHelp();
    return;
  }
  if (subcommand === 'serve') {
    await runServe(rest);
    return;
  }
  if (subcommand === 'issue-user') {
    runIssueUser(rest);
    return;
  }
  throw new Error(`未知子命令: ${subcommand}`);
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`[dazi-dev] 错误: ${message}`);
  process.exit(1);
});
