/**
 * 搭子小窝 V2 HTTP 传输层：POST /v2/dazi，Bearer 仅由内存传入，所有错误转为可读中文且不反射敏感数据。
 */
import type { NestCommand, NestReply, NestRequest } from '@/domain/dazi/nest';
import { getCurrentLocale } from '@/i18n/core';

import { daziErrorText, resolveDaziServerError } from './errorText';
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

function sanitizeServerMessage(code: unknown, raw: unknown, sensitive: readonly string[], status: number): string {
  return resolveDaziServerError({ code, raw, sensitive, status, scope: 'nest' });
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
        'Accept-Language': getCurrentLocale(),
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
      ...(controller ? { signal: controller.signal } : {}),
    });
  } catch {
    throw new NestTransportError('network', daziErrorText('NETWORK_ERROR'));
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
      throw new NestTransportError('auth', daziErrorText('TOKEN_INVALID'), response.status);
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
    throw new NestTransportError('server', daziErrorText('BAD_RESPONSE'), response.status);
  }

  return parsed;
}
