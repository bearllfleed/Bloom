import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { DatabaseSync } from 'node:sqlite';
import { openDaziDatabase } from './db';
import { NestService } from './nestService';
import { validateNestRequestBody } from './nestValidate';
import { DaziService } from './service';
import { validateRequestBody } from './validate';

const MAX_BODY_BYTES = 64 * 1024;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', 'localhost']);

export type DaziServerOptions = {
  host?: string;
  port?: number;
  dbPath?: string;
  db?: DatabaseSync;
  clock?: () => number;
};

export type RunningDaziServer = {
  server: Server;
  db: DatabaseSync;
  service: DaziService;
  nestService: NestService;
  host: string;
  port: number;
  url: string;
  close: () => Promise<void>;
};

export function assertLoopbackHost(host: string): void {
  if (!LOOPBACK_HOSTS.has(host)) {
    throw new Error('仅支持监听本机回环地址（127.0.0.1 / ::1 / localhost），禁止暴露公网服务');
  }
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
  const chunks: Buffer[] = [];
  let total = 0;

  for await (const chunk of req) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : (chunk as Buffer);
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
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

export function createDaziRequestHandler(
  service: DaziService,
  nestService?: NestService,
): (req: IncomingMessage, res: ServerResponse) => void {
  return (req, res) => {
    void handleRequest(service, nestService, req, res);
  };
}

async function handleRequest(
  service: DaziService,
  nestService: NestService | undefined,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const rawUrl = req.url ?? '/';
  const pathname = rawUrl.split('?')[0] ?? '/';

  if (pathname === '/health') {
    if (req.method !== 'GET') {
      sendJson(res, 405, { code: 'METHOD_NOT_ALLOWED', error: '请求方法不支持' });
      return;
    }
    sendJson(res, 200, { ok: true });
    return;
  }

  if (pathname !== '/v1/dazi' && pathname !== '/v2/dazi') {
    sendJson(res, 404, { code: 'NOT_FOUND', error: '接口路径不存在' });
    return;
  }

  if (req.method !== 'POST') {
    sendJson(res, 405, { code: 'METHOD_NOT_ALLOWED', error: '仅支持 POST 请求' });
    return;
  }

  if (pathname === '/v2/dazi') {
    if (!nestService) {
      sendJson(res, 404, { code: 'NOT_FOUND', error: '接口路径不存在' });
      return;
    }
    // 不记录请求头、Bearer 令牌或请求体，仅做摘要鉴权
    const account = nestService.authenticate(req.headers.authorization);
    if (!account) {
      sendJson(res, 401, { code: 'TOKEN_INVALID', error: '身份码无效或已失效，请重新验证' });
      return;
    }

    let parsedBody: unknown;
    try {
      parsedBody = await readJsonBody(req);
    } catch (err) {
      if (err instanceof PayloadTooLargeError) {
        sendJson(res, 413, { code: 'PAYLOAD_TOO_LARGE', error: '请求体过大' });
        return;
      }
      sendJson(res, 400, { code: 'VALIDATION_ERROR', error: '请求体格式无效' });
      return;
    }

    const validated = validateNestRequestBody(parsedBody);
    if (!validated.ok) {
      sendJson(res, validated.status, { code: 'VALIDATION_ERROR', error: validated.error });
      return;
    }

    try {
      const result = nestService.execute(account, validated.value);
      if (!result.ok) {
        sendJson(res, result.status, { error: result.error });
        return;
      }
      sendJson(res, result.status, result.reply);
    } catch {
      sendJson(res, 500, { code: 'SERVER_UNAVAILABLE', error: '服务暂时不可用，请稍后重试' });
    }
    return;
  }

  // 不记录请求头、Bearer 令牌或请求体，仅做摘要鉴权
  const account = service.authenticate(req.headers.authorization);
  if (!account) {
    sendJson(res, 401, { code: 'TOKEN_INVALID', error: '身份码无效或已失效，请重新验证' });
    return;
  }

  let parsedBody: unknown;
  try {
    parsedBody = await readJsonBody(req);
  } catch (err) {
    if (err instanceof PayloadTooLargeError) {
      sendJson(res, 413, { error: '请求体过大' });
      return;
    }
    sendJson(res, 400, { error: '请求体格式无效' });
    return;
  }

  const validated = validateRequestBody(parsedBody);
  if (!validated.ok) {
    sendJson(res, validated.status, { error: validated.error });
    return;
  }

  try {
    const result = service.execute(account, validated.value);
    if (!result.ok) {
      sendJson(res, result.status, { error: result.error });
      return;
    }
    sendJson(res, result.status, result.reply);
  } catch {
    sendJson(res, 500, { error: '服务暂时不可用，请稍后重试' });
  }
}

export async function startDaziServer(options: DaziServerOptions = {}): Promise<RunningDaziServer> {
  const host = options.host ?? '127.0.0.1';
  assertLoopbackHost(host);

  const port = options.port ?? 0;
  const ownsDb = !options.db;
  const db = options.db ?? openDaziDatabase(options.dbPath ?? ':memory:');
  const service = new DaziService(db, options.clock);
  const nestService = new NestService(db, options.clock, (accountId, now) => service.purgeAccountV1(accountId, now));
  const server = createServer(createDaziRequestHandler(service, nestService));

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

  const addr = server.address() as AddressInfo;
  const boundHost = addr.family === 'IPv6' ? `[${addr.address}]` : addr.address;
  const url = `http://${boundHost}:${addr.port}`;

  return {
    server,
    db,
    service,
    nestService,
    host: addr.address,
    port: addr.port,
    url,
    async close() {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => {
          if (err) reject(err);
          else resolve();
        });
      });
      if (ownsDb) {
        db.close();
      }
    },
  };
}
