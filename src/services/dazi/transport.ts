/**
 * 搭子 HTTP 传输层：POST /v1/dazi，Bearer 仅由内存传入，所有错误转为可展示中文且不反射用户输入或敏感数据。
 */
import type { Command, Reply, RequestBody } from '@/domain/dazi/contract';
import { getCurrentLocale } from '@/i18n/core';

import { daziErrorText, resolveDaziServerError } from './errorText';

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

function sanitizeServerMessage(code: unknown, raw: unknown, sensitive: readonly string[], status: number): string {
  return resolveDaziServerError({ code, raw, sensitive, status, scope: 'dazi' });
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
        'Accept-Language': getCurrentLocale(),
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
      ...(controller ? { signal: controller.signal } : {}),
    });
  } catch {
    throw new DaziTransportError('network', daziErrorText('NETWORK_ERROR'));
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
    const obj = parsed && typeof parsed === 'object' ? (parsed as { code?: unknown; error?: unknown }) : null;
    const message = sanitizeServerMessage(obj?.code, obj?.error, sensitive, response.status);
    if (response.status === 401) {
      throw new DaziTransportError('auth', daziErrorText('TOKEN_INVALID'), response.status);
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
    throw new DaziTransportError('server', daziErrorText('BAD_RESPONSE'), response.status);
  }

  return parsed;
}
