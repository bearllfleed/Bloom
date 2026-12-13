/**
 * 搭子 HTTP 传输层：POST /v1/dazi，Bearer 仅由内存传入，所有错误转为可展示中文且不反射用户输入或敏感数据。
 */
import type { Command, Reply, RequestBody } from '@/domain/dazi/contract';

export type DaziTransportErrorKind = 'network' | 'auth' | 'forbidden' | 'server' | 'invalid';

export class DaziTransportError extends Error {
  constructor(
    readonly kind: DaziTransportErrorKind,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'DaziTransportError';
  }
}

const REQUEST_TIMEOUT_MS = 12_000;

function collectSensitiveFragments(token: string, command: Command): string[] {
  const list = [token];
  if ('token' in command && typeof command.token === 'string' && command.token) {
    list.push(command.token);
  }
  return list.filter((s) => s.length > 0);
}

function sanitizeServerMessage(raw: unknown, sensitive: readonly string[], status: number): string {
  if (typeof raw === 'string') {
    const msg = raw.trim();
    const hasSensitive =
      sensitive.some((secret) => msg.includes(secret)) ||
      /bearer|authorization|https?:\/\/|<[^>]+>|stack|sql|select\s|insert\s/i.test(msg);
    if (msg.length > 0 && msg.length <= 120 && !hasSensitive && /[\u4e00-\u9fff]/.test(msg)) {
      return msg;
    }
  }
  if (status === 401) return '身份码无效或已失效，请重新输入';
  if (status === 403) return '当前没有执行该操作的权限';
  if (status === 429) return '请求太频繁了，请稍后再试';
  if (status >= 500) return '搭子服务暂时不可用，请稍后重试';
  return '请求未通过校验，请刷新后重试';
}

function isValidReply(value: unknown): value is Reply {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<Reply>;
  return typeof candidate.subject === 'string' && candidate.subject.length > 0 && Array.isArray(candidate.teams);
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export async function postDaziCommand(
  endpoint: string,
  token: string,
  requestId: string,
  command: Command,
  fetchImpl: FetchLike = fetch,
): Promise<Reply> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : null;
  const body: RequestBody = { requestId, command };
  const sensitive = collectSensitiveFragments(token, command);

  let response: Response;
  try {
    response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
      ...(controller ? { signal: controller.signal } : {}),
    });
  } catch {
    throw new DaziTransportError('network', '当前无法连接搭子服务，请检查网络后重试');
  } finally {
    if (timer) clearTimeout(timer);
  }

  let parsed: unknown = null;
  try {
    parsed = await response.json();
  } catch {
    parsed = null;
  }

  if (!response.ok) {
    const serverError =
      parsed && typeof parsed === 'object' && 'error' in parsed ? (parsed as { error?: unknown }).error : undefined;
    const message = sanitizeServerMessage(serverError, sensitive, response.status);
    if (response.status === 401) {
      throw new DaziTransportError('auth', '身份码无效或已失效，请重新输入', response.status);
    }
    if (response.status === 403) {
      throw new DaziTransportError('forbidden', message, response.status);
    }
    throw new DaziTransportError(
      response.status >= 500 || response.status === 429 ? 'server' : 'invalid',
      message,
      response.status,
    );
  }

  if (!isValidReply(parsed)) {
    throw new DaziTransportError('server', '搭子服务返回格式异常，请稍后重试', response.status);
  }

  return parsed;
}
