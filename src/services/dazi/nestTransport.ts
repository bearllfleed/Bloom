/**
 * 搭子小窝 V2 HTTP 传输层：POST /v2/dazi，Bearer 仅由内存传入，所有错误转为可读中文且不反射敏感数据。
 */
import type { NestCommand, NestReply, NestRequest } from '@/domain/dazi/nest';

import type { FetchLike } from './transport';

export type NestTransportErrorKind = 'network' | 'auth' | 'forbidden' | 'conflict' | 'gone' | 'server' | 'invalid';

export class NestTransportError extends Error {
  constructor(
    readonly kind: NestTransportErrorKind,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'NestTransportError';
  }
}

const REQUEST_TIMEOUT_MS = 12_000;

function collectSensitiveFragments(token: string, command: NestCommand): string[] {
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
  if (status === 404) return '目标小窝或分享项目不存在，请刷新后重试';
  if (status === 409) return '小窝状态已变化或操作冲突，请刷新后重试';
  if (status === 410) return '这份邀请已不可用，请让朋友重新邀请';
  if (status === 429) return '请求太频繁了，请稍后再试';
  if (status >= 500) return '搭子服务暂时不可用，请稍后重试';
  return '请求未通过校验，请刷新后重试';
}

function isValidNestReply(value: unknown): value is NestReply {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<NestReply>;
  return (
    typeof candidate.subject === 'string' &&
    candidate.subject.length > 0 &&
    typeof candidate.pro === 'boolean' &&
    typeof candidate.allowReminders === 'boolean' &&
    Array.isArray(candidate.nests) &&
    Array.isArray(candidate.ownKeys)
  );
}

export async function postNestCommand(
  endpoint: string,
  token: string,
  requestId: string,
  command: NestCommand,
  fetchImpl: FetchLike = fetch,
): Promise<NestReply> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : null;
  const body: NestRequest = { requestId, command };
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
    throw new NestTransportError('network', '当前无法连接搭子服务，请检查网络后重试');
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
      throw new NestTransportError('auth', '身份码无效或已失效，请重新输入', response.status);
    }
    if (response.status === 403) {
      throw new NestTransportError('forbidden', message, response.status);
    }
    if (response.status === 409) {
      throw new NestTransportError('conflict', message, response.status);
    }
    if (response.status === 410) {
      throw new NestTransportError('gone', message, response.status);
    }
    throw new NestTransportError(
      response.status >= 500 || response.status === 429 ? 'server' : 'invalid',
      message,
      response.status,
    );
  }

  if (!isValidNestReply(parsed)) {
    throw new NestTransportError('server', '搭子服务返回格式异常，请稍后重试', response.status);
  }

  return parsed;
}
