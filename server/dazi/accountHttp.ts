import { accountNestRequest } from './accountNest';
import { allowsRecoveryCommand } from './membership';
import { dispatchPush, installInbox, pushAvailable } from './nestPush';
import { mkdirSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { recoveryAccess } from './recoveryPolicy';
import { executeRecovery } from './recoveryService';
import { RECOVERY_ERROR_SPECS } from '../../src/domain/dazi/recoveryContract';
import { openDaziDatabase, withTransaction } from './db';
import { NestService } from './nestService';
import { buildM1ErrorResponse, buildRecoveryOverview } from './accountOverview';
import { AccountService } from './accountService';
import { validateRecoveryRequestBody } from './recoveryValidate';

const MAX_BODY_BYTES = 64 * 1024;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', 'localhost']);

export type AccountServerOptions = {
  dbPath: string;
  disablePushWorker?: boolean;
  host?: string;
  allowLan?: boolean;
  port?: number;
  clock?: () => number;
  secret: string;
  deliverCode: (email: string, code: string, purpose: string) => Promise<void>;
};

export type RunningAccountServer = {
  server: Server;
  db: DatabaseSync;
  accountService: AccountService;
  nestService: NestService;
  host: string;
  port: number;
  url: string;
  close: () => Promise<void>;
};

function isPrivateIpv4Host(host: string): boolean {
  const parts = host.split('.').map(Number);
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) return false;
  return (
    parts[0] === 10 ||
    (parts[0] === 172 && parts[1]! >= 16 && parts[1]! <= 31) ||
    (parts[0] === 192 && parts[1] === 168)
  );
}

export function assertLoopbackHost(host: string, allowLan = false): void {
  if (LOOPBACK_HOSTS.has(host)) return;
  if (allowLan && isPrivateIpv4Host(host)) return;
  throw new Error('仅支持监听本机回环地址（127.0.0.1 / ::1 / localhost），禁止暴露公网服务');
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

class PayloadTooLargeError extends Error {}
class InvalidJsonError extends Error {}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const contentLengthHeader = req.headers['content-length'];
  if (typeof contentLengthHeader === 'string') {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
      throw new PayloadTooLargeError('请求体过大');
    }
  }

  const chunks: Buffer[] = [];
  let total = 0;

  for await (const chunk of req) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : (chunk as Buffer);
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      req.destroy();
      throw new PayloadTooLargeError('请求体过大');
    }
    chunks.push(buf);
  }

  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) {
    throw new InvalidJsonError('请求体不能为空');
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new InvalidJsonError('请求体 JSON 格式无效');
  }
}

export function createAccountRequestHandler(params: {
  db: DatabaseSync;
  accountService: AccountService;
  nestService: NestService;
  matchSecret: string;
  clock: () => number;
}): (req: IncomingMessage, res: ServerResponse) => void {
  return (req, res) => {
    void handleAccountHttpRequest(params, req, res);
  };
}

async function handleAccountHttpRequest(
  params: {
    db: DatabaseSync;
    accountService: AccountService;
    nestService: NestService;
    matchSecret: string;
    clock: () => number;
  },
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const rawUrl = req.url ?? '/';
  const pathname = rawUrl.split('?')[0] ?? '/';

  if (pathname === '/health') {
    if (req.method !== 'GET') {
      sendJson(res, 405, { ok: false, code: 'METHOD_NOT_ALLOWED', error: '请求方法不支持' });
      return;
    }
    sendJson(res, 200, { ok: true });
    return;
  }

  // 严格环境隔离：绝不挂载 /v1/dazi、/v2/dazi 或任何测试读码路由
  if (pathname !== '/v3/account' && pathname !== '/v3/dazi' && pathname !== '/v3/nests') {
    sendJson(res, 404, { ok: false, code: 'NOT_FOUND', error: '接口路径不存在' });
    return;
  }

  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, code: 'METHOD_NOT_ALLOWED', error: '仅支持 POST 请求' });
    return;
  }

  if (pathname === '/v3/account') {
    let parsedBody: unknown;
    try {
      parsedBody = await readJsonBody(req);
    } catch (err) {
      if (err instanceof PayloadTooLargeError) {
        sendJson(res, 413, { ok: false, code: 'PAYLOAD_TOO_LARGE', error: '请求体过大' });
        return;
      }
      sendJson(res, 400, { ok: false, code: 'VALIDATION_ERROR', error: '请求体格式无效' });
      return;
    }

    try {
      // 严禁记录请求头、Bearer 令牌、邮箱或验证码
      const acceptLang =
        typeof req.headers['accept-language'] === 'string' ? req.headers['accept-language'] : undefined;
      const result = await params.accountService.execute(parsedBody, req.headers.authorization, 'http', acceptLang);
      sendJson(res, result.status, result.body);
    } catch {
      sendJson(res, 500, { ok: false, code: 'INTERNAL_ERROR', error: '账号服务暂时不可用，请稍后重试' });
    }
    return;
  }

  // POST /v3/dazi：仅允许正式 M1 accessToken 鉴权（绝不接受 V2 测试身份码）
  const auth = params.accountService.authenticate(req.headers.authorization);
  if (!auth) {
    sendJson(res, 401, buildM1ErrorResponse('SESSION_EXPIRED', '登录会话无效或已失效，请重新验证'));
    return;
  }

  let parsedBody: unknown;
  try {
    parsedBody = await readJsonBody(req);
  } catch (err) {
    if (err instanceof PayloadTooLargeError) {
      sendJson(res, 413, buildM1ErrorResponse('VALIDATION_ERROR', '请求体过大'));
      return;
    }
    sendJson(res, 400, buildM1ErrorResponse('VALIDATION_ERROR', '请求体格式无效'));
    return;
  }

  if (pathname === '/v3/nests') {
    try {
      const result = accountNestRequest(params, req.headers.authorization, parsedBody);
      sendJson(res, result.status, result.body);
    } catch {
      sendJson(res, 500, { ok: false, error: '小窝服务暂时不可用，请稍后重试' });
    }
    return;
  }
  const validated = validateRecoveryRequestBody(parsedBody);
  if (!validated.ok) {
    sendJson(res, validated.status, buildM1ErrorResponse(validated.code, validated.error, validated.details));
    return;
  }

  const started = performance.now();
  const cmd = validated.value.command;
  let outcome = 'INTERNAL_ERROR';
  try {
    const reply = withTransaction(params.db, () => {
      const current = params.accountService.authenticate(req.headers.authorization);
      if (!current) return buildM1ErrorResponse('SESSION_EXPIRED', '请重新登录');
      const now = params.clock();
      if (current.account.tier !== 'pro' && !allowsRecoveryCommand(cmd.type))
        return buildM1ErrorResponse('ENTITLEMENT_REQUIRED', '使用搭子需要有效 Pro');
      const access = recoveryAccess(current.account.subject, cmd);
      if (access === 'paused')
        return buildM1ErrorResponse('RECOVERY_PAUSED', RECOVERY_ERROR_SPECS.RECOVERY_PAUSED.description);
      const view = buildRecoveryOverview({
        db: params.db,
        nestService: params.nestService,
        account: current.account,
        currentDeviceId: current.deviceId,
        devices: params.accountService.listDevices(current.account.id),
        clock: () => now,
        requestId: validated.value.requestId,
        ...(cmd.type === 'recoveryOverview' ? { cursor: cmd.cursor, limit: cmd.limit } : {}),
      });
      if (!view.ok) return view.error;
      if (cmd.type === 'recoveryOverview') return view.envelope;
      if (access === 'manual') {
        const { serverTime, serverDate, epoch, protocolVersion } = view.envelope;
        return {
          ok: true,
          commandType: 'matchCatalog',
          serverTime,
          serverDate,
          epoch,
          protocolVersion,
          data: { keys: [], entries: [] },
        } as const;
      }
      return executeRecovery(
        params.db,
        params.nestService,
        current.account,
        view.envelope.data,
        view.envelope.epoch,
        now,
        validated.value,
        params.matchSecret,
      );
    });
    outcome = !reply.ok ? reply.code : reply.commandType === 'operationStatus' ? reply.data.status : 'ok';
    sendJson(res, reply.ok ? 200 : RECOVERY_ERROR_SPECS[reply.code].status, reply);
  } catch {
    sendJson(res, 500, buildM1ErrorResponse('VALIDATION_ERROR', '服务暂时不可用，请稍后重试'));
  } finally {
    if (process.env.BLOOM_RECOVERY_METRICS === '1') {
      console.info(
        JSON.stringify({ event: 'recovery', command: cmd.type, outcome, ms: Math.round(performance.now() - started) }),
      );
    }
  }
}

export async function startAccountServer(options: AccountServerOptions): Promise<RunningAccountServer> {
  const host = options.host ?? '127.0.0.1';
  assertLoopbackHost(host, options.allowLan === true);

  const port = options.port ?? 0;
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error('端口号无效');
  }
  if (typeof options.secret !== 'string' || options.secret.trim().length === 0) {
    throw new Error('必须提供非空的账号服务签名密钥 secret');
  }
  if (typeof options.deliverCode !== 'function') {
    throw new Error('必须提供 deliverCode 验证码投递函数');
  }

  const clock = options.clock ?? (() => Date.now());
  if (options.dbPath !== ':memory:' && !options.dbPath.startsWith('file:')) {
    mkdirSync(dirname(options.dbPath), { recursive: true, mode: 0o700 });
  }

  const db = openDaziDatabase(options.dbPath);

  let accountService: AccountService;
  let nestService: NestService;
  try {
    accountService = new AccountService(db, {
      clock,
      secret: options.secret,
      deliverCode: options.deliverCode,
    });
    nestService = new NestService(db, clock);
    installInbox(db);
  } catch (err) {
    db.close();
    throw err;
  }

  const server = createServer(
    createAccountRequestHandler({
      db,
      accountService,
      nestService,
      matchSecret: options.secret,
      clock,
    }),
  );

  try {
    await new Promise<void>((resolve, reject) => {
      const onError = (err: Error) => {
        server.off('error', onError);
        reject(err);
      };
      server.once('error', onError);
      server.listen(port, host, () => {
        server.off('error', onError);
        resolve();
      });
    });
  } catch (err) {
    db.close();
    throw err;
  }

  let pending: Promise<void> | undefined;
  const worker =
    !options.disablePushWorker && pushAvailable()
      ? setInterval(() => {
          if (!pending)
            pending = dispatchPush(db, clock())
              .catch(() => console.warn('小窝通知暂时无法处理'))
              .finally(() => {
                pending = undefined;
              });
        }, 1000)
      : undefined;
  worker?.unref();
  const addr = server.address() as AddressInfo;
  const boundHost = addr.family === 'IPv6' ? `[${addr.address}]` : addr.address;
  const url = `http://${boundHost}:${addr.port}`;

  return {
    server,
    db,
    accountService,
    nestService,
    host: addr.address,
    port: addr.port,
    url,
    async close() {
      clearInterval(worker);
      await pending;
      await new Promise<void>((resolve, reject) => {
        server.close((err) => {
          if (err) reject(err);
          else resolve();
        });
      });
      db.close();
    },
  };
}
