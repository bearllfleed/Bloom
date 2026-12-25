/**
 * 搭子正式账号与 授权恢复状态服务：
 * - 导出可注入工厂 createAccountClient、单例 accountClient 与 Hook useAccountState()；
 * - 仅将必需 refreshToken 存入真实平台安全存储（expo-secure-store），accessToken 仅驻内存；
 * - refresh 轮换严格单飞互斥（single-flight），并发 401 复用新令牌，防重放触发家族撤销；
 * - sessionGen + verifySeq + AbortController 隔离并发请求、切号、登出与设备撤销，严防迟到回包串号；
 * - AppState 回到前台自动重验会话与只读概览，离线时保留安全凭据等待重连，绝不写入旧 nestClient 流程。
 *
 * @example
 * ```ts
 * // 主审/页面集成示例：
 * // 1. 生产/开发运行直接使用单例与 Hook：
 * //    const state = useAccountState();
 * //    useEffect(() => { void accountClient.restore(); }, []);
 * //
 * // 2. 测试或自定义环境使用可注入工厂：
 * const client = createAccountClient({
 *   resolveConfig: () => ({
 *     configured: true,
 *     baseUrl: 'http://127.0.0.1:8787',
 *     accountEndpoint: 'http://127.0.0.1:8787/v3/account',
 *     daziEndpoint: 'http://127.0.0.1:8787/v3/dazi',
 *   }),
 *   credentialStore: mySecureStore,
 *   fetchImpl: customFetch,
 * });
 * await client.restore();
 * const challenge = await client.requestCode('user@example.com', 'login');
 * await client.verifyCode(challenge.challengeId, '123456');
 * ```
 */
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import {
  postRecoveryCommand,
  postAccountNest,
  AccountTransportError,
  postAccountCommand,
  postRecoveryOverview,
} from './accountTransport';
import type { RecoveryOverviewData } from '@/domain/dazi/recoveryContract';
import { translate } from '@/i18n/core';
import { getAccountDeviceInfo, type AccountDeviceInfo } from '@/platform/accountDevice';
import { accountSecureStore, type AccountCredentialStore } from '@/platform/accountSecureStore';
import { clock } from '@/platform/clock';
import { newId } from '@/utils/id';

import { resolveAccountConfig } from './accountConfig';
import type {
  AccountClient,
  AccountCodePurpose,
  AccountConfig,
  AccountIdentity,
  AccountSession,
  AccountState,
  RequestCodeResult,
} from './accountTypes';
import type { FetchLike } from './transport';

const t = (key: string, opts?: Record<string, unknown>) => translate(`service.account.${key}`, { ns: 'dazi', ...opts });

export interface AccountClientDeps {
  resolveConfig?: () => AccountConfig;
  credentialStore?: AccountCredentialStore;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  getNow?: () => number;
  getDeviceInfo?: () => AccountDeviceInfo;
  subscribeAppState?: (listener: (nextState: string) => void) => () => void;
  makeId?: () => string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/;
const VALID_PURPOSES: ReadonlySet<string> = new Set<AccountCodePurpose>([
  'auth',
  'login',
  'register',
  'recover',
  'revoke',
]);

function defaultSubscribeAppState(listener: (nextState: string) => void): () => void {
  if (!AppState || typeof AppState.addEventListener !== 'function') {
    return () => {};
  }
  const sub = AppState.addEventListener('change', listener);
  return () => sub.remove();
}

function defaultCurrentAppState(): string {
  try {
    return AppState && typeof AppState.currentState === 'string' ? AppState.currentState : 'active';
  } catch {
    return 'active';
  }
}

function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  if (Object.isFrozen(value)) return value;
  if (Array.isArray(value)) {
    for (const item of value) {
      deepFreeze(item);
    }
  } else {
    for (const val of Object.values(value as Record<string, unknown>)) {
      deepFreeze(val);
    }
  }
  return Object.freeze(value);
}

function identityOf(session: AccountSession): AccountIdentity {
  return {
    subject: session.subject,
    deviceId: session.deviceId,
    maskedEmail: session.maskedEmail,
  };
}

function normalizeEmail(raw: string): string {
  if (typeof raw !== 'string' || CONTROL_CHARS_RE.test(raw)) {
    throw new Error(t('invalidEmail'));
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 254 || !EMAIL_RE.test(trimmed)) {
    throw new Error(t('invalidEmail'));
  }
  return trimmed;
}

function normalizeTokenInput(raw: string, maxLen: number, label: string): string {
  if (typeof raw !== 'string' || CONTROL_CHARS_RE.test(raw)) {
    throw new Error(t('invalidFormat', { label }));
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > maxLen) {
    throw new Error(t('cannotBeEmpty', { label }));
  }
  return trimmed;
}

function toUserErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof AccountTransportError) {
    return error.message;
  }
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
}

export function createAccountClient(deps: AccountClientDeps = {}): AccountClient {
  const getConfig = deps.resolveConfig ?? (() => resolveAccountConfig());
  const credentialStore = deps.credentialStore ?? accountSecureStore;
  const fetchImpl = deps.fetchImpl;
  const timeoutMs = deps.timeoutMs;
  const getNow = deps.getNow ?? (() => clock.now());
  const getDeviceInfo = deps.getDeviceInfo ?? getAccountDeviceInfo;
  const subscribeAppState = deps.subscribeAppState ?? defaultSubscribeAppState;
  const makeId = deps.makeId ?? (() => newId());

  const listeners = new Set<() => void>();
  const inFlightOps = new Set<symbol>();
  const sessionControllers = new Set<AbortController>();
  const authFlowControllers = new Set<AbortController>();
  const originCredentialQueues = new Map<string, Promise<unknown>>();

  function enqueueOriginCredentialOp<T>(origin: string, task: () => Promise<T>): Promise<T> {
    const prev = originCredentialQueues.get(origin) ?? Promise.resolve();
    const run = prev.then(task, task);
    const settled = run.then(
      () => undefined,
      () => undefined,
    );
    originCredentialQueues.set(origin, settled);
    void settled.then(() => {
      if (originCredentialQueues.get(origin) === settled) {
        originCredentialQueues.delete(origin);
      }
    });
    return run;
  }

  function readTokenSerialized(origin: string): Promise<string | null> {
    return enqueueOriginCredentialOp(origin, () => credentialStore.readRefreshToken(origin));
  }

  function writeTokenIfCurrent(origin: string, refreshToken: string, guard: () => boolean): Promise<void> {
    return enqueueOriginCredentialOp(origin, async () => {
      if (!guard()) {
        throw new AccountTransportError('aborted', t('sessionChanged'));
      }
      await credentialStore.writeRefreshToken(origin, refreshToken);
    });
  }

  function clearTokenIfCurrent(origin: string, guard: () => boolean): Promise<void> {
    return enqueueOriginCredentialOp(origin, async () => {
      if (!guard()) {
        return;
      }
      await credentialStore.clearRefreshToken(origin);
    });
  }

  let state: AccountState = deepFreeze({
    configured: getConfig().configured,
    busy: false,
    restoring: false,
    identity: null,
    overview: null,
    error: null,
  });

  let session: AccountSession | null = null;
  let sessionOrigin: string | null = null;
  let sessionGen = 0;
  let verifySeq = 0;
  let pendingOfflineRestore = false;

  let restoreInFlight: { gen: number; promise: Promise<void> } | null = null;
  let refreshInFlight: { gen: number; promise: Promise<AccountSession> } | null = null;
  let overviewInFlight: { gen: number; promise: Promise<RecoveryOverviewData> } | null = null;

  let appStateUnsub: (() => void) | null = null;
  let lastAppState = defaultCurrentAppState();

  function emit(): void {
    for (const listener of listeners) {
      listener();
    }
  }

  function setState(patch: Partial<AccountState>): void {
    const nextConfigured = patch.configured ?? state.configured;
    const nextBusy = patch.busy ?? state.busy;
    const nextRestoring = patch.restoring ?? state.restoring;
    const nextIdentity = patch.identity !== undefined ? patch.identity : state.identity;
    const nextOverview = patch.overview !== undefined ? patch.overview : state.overview;
    const nextError = patch.error !== undefined ? patch.error : state.error;

    if (
      nextConfigured === state.configured &&
      nextBusy === state.busy &&
      nextRestoring === state.restoring &&
      nextIdentity === state.identity &&
      nextOverview === state.overview &&
      nextError === state.error
    ) {
      return;
    }

    state = deepFreeze({
      configured: nextConfigured,
      busy: nextBusy,
      restoring: nextRestoring,
      identity: nextIdentity === null ? null : { ...nextIdentity },
      overview: nextOverview,
      error: nextError,
    });
    emit();
  }

  function startOp(): symbol {
    const token = Symbol();
    inFlightOps.add(token);
    setState({ busy: true });
    return token;
  }

  function endOp(token: symbol): void {
    inFlightOps.delete(token);
    setState({ busy: inFlightOps.size > 0 });
  }

  function abortSet(controllers: Set<AbortController>): void {
    for (const controller of controllers) {
      try {
        controller.abort();
      } catch {
        // 忽略中止异常
      }
    }
    controllers.clear();
  }

  function trackController(controllers: Set<AbortController>): AbortController | undefined {
    if (typeof AbortController === 'undefined') return undefined;
    const controller = new AbortController();
    controllers.add(controller);
    return controller;
  }

  function untrackController(controllers: Set<AbortController>, controller: AbortController | undefined): void {
    if (controller) controllers.delete(controller);
  }

  function syncConfigured(): AccountConfig {
    const cfg = getConfig();
    if (session !== null && sessionOrigin !== null && (!cfg.configured || cfg.baseUrl !== sessionOrigin)) {
      invalidateLocalSession(null);
    }
    if (cfg.configured !== state.configured) {
      setState({ configured: cfg.configured });
    }
    return cfg;
  }

  function requireConfigured(): { baseUrl: string; accountEndpoint: string; daziEndpoint: string } {
    const cfg = syncConfigured();
    if (!cfg.configured || !cfg.baseUrl || !cfg.accountEndpoint || !cfg.daziEndpoint) {
      throw new Error(t('notConfigured'));
    }
    return {
      baseUrl: cfg.baseUrl,
      accountEndpoint: cfg.accountEndpoint,
      daziEndpoint: cfg.daziEndpoint,
    };
  }

  function invalidateLocalSession(errorMessage: string | null): void {
    sessionGen += 1;
    abortSet(sessionControllers);
    session = null;
    sessionOrigin = null;
    refreshInFlight = null;
    overviewInFlight = null;
    restoreInFlight = null;
    pendingOfflineRestore = false;
    inFlightOps.clear();
    setState({
      busy: false,
      restoring: false,
      identity: null,
      overview: null,
      error: errorMessage,
    });
  }

  function ensureAppStateSubscribed(): void {
    if (appStateUnsub) return;
    lastAppState = defaultCurrentAppState();
    appStateUnsub = subscribeAppState((nextAppState) => {
      const prev = lastAppState;
      lastAppState = nextAppState;
      if (prev === 'active' || nextAppState !== 'active') {
        return;
      }
      const cfg = syncConfigured();
      if (!cfg.configured) return;
      if (session !== null) {
        const activeGen = sessionGen;
        void revalidateSessionOnForeground(activeGen);
        return;
      }
      if (pendingOfflineRestore) {
        void client.restore();
      }
    });
  }

  async function refreshWithMutex(
    gen: number,
    options: { failedAccessToken?: string; initialRefreshToken?: string } = {},
  ): Promise<AccountSession> {
    if (gen !== sessionGen) {
      throw new AccountTransportError('aborted', t('sessionChanged'));
    }

    if (
      session &&
      options.failedAccessToken &&
      session.accessToken !== options.failedAccessToken &&
      getNow() < session.expiresAt
    ) {
      return session;
    }

    if (refreshInFlight && refreshInFlight.gen === gen) {
      return refreshInFlight.promise;
    }

    const { baseUrl, accountEndpoint } = requireConfigured();
    const promise = (async (): Promise<AccountSession> => {
      const refreshToken = options.initialRefreshToken ?? session?.refreshToken ?? (await readTokenSerialized(baseUrl));
      if (gen !== sessionGen) {
        throw new AccountTransportError('aborted', t('sessionChanged'));
      }
      if (!refreshToken) {
        throw new AccountTransportError('auth', t('authInvalid'), 401);
      }

      const controller = trackController(sessionControllers);
      let nextSession: AccountSession;
      try {
        nextSession = await postAccountCommand(
          accountEndpoint,
          { type: 'refresh', refreshToken },
          {
            fetchImpl,
            timeoutMs,
            signal: controller?.signal,
          },
        );
      } catch (err) {
        if (err instanceof AccountTransportError && (err.kind === 'auth' || err.kind === 'forbidden')) {
          let clearErr: unknown = null;
          try {
            await clearTokenIfCurrent(baseUrl, () => gen === sessionGen);
          } catch (cErr) {
            clearErr = cErr;
          }
          if (gen === sessionGen) {
            invalidateLocalSession(
              clearErr ? toUserErrorMessage(clearErr, t('authExpiredAndClearFailed')) : t('authExpired'),
            );
          }
        }
        throw err;
      } finally {
        untrackController(sessionControllers, controller);
      }

      if (gen !== sessionGen) {
        throw new AccountTransportError('aborted', t('sessionChanged'));
      }

      if (session && nextSession.subject !== session.subject) {
        let clearErr: unknown = null;
        try {
          await clearTokenIfCurrent(baseUrl, () => gen === sessionGen);
        } catch (cErr) {
          clearErr = cErr;
        }
        if (gen === sessionGen) {
          invalidateLocalSession(
            clearErr ? toUserErrorMessage(clearErr, t('identityChangedAndClearFailed')) : t('identityChanged'),
          );
        }
        throw new AccountTransportError('auth', t('identityChanged'), 401);
      }

      try {
        await writeTokenIfCurrent(baseUrl, nextSession.refreshToken, () => gen === sessionGen);
      } catch (err) {
        if (err instanceof AccountTransportError && err.kind === 'aborted') {
          throw err;
        }
        // 仅当当前代次仍有效时才清理旧凭据，避免误删新账号或新登录会话的凭据
        if (gen === sessionGen) {
          await clearTokenIfCurrent(baseUrl, () => gen === sessionGen).catch(() => {});
          if (gen === sessionGen) {
            invalidateLocalSession(toUserErrorMessage(err, t('saveCredentialsFailed')));
          }
        }
        throw err;
      }

      if (gen !== sessionGen) {
        throw new AccountTransportError('aborted', t('sessionChanged'));
      }

      session = nextSession;
      sessionOrigin = baseUrl;
      pendingOfflineRestore = false;
      setState({
        identity: identityOf(nextSession),
      });
      return nextSession;
    })();

    const tracked = { gen, promise };
    refreshInFlight = tracked;
    try {
      return await promise;
    } finally {
      if (refreshInFlight === tracked) {
        refreshInFlight = null;
      }
    }
  }

  async function ensureValidSession(gen: number): Promise<AccountSession> {
    if (gen !== sessionGen || !session) {
      throw new AccountTransportError('auth', t('loginRequired'), 401);
    }
    if (getNow() < session.expiresAt) {
      return session;
    }
    return refreshWithMutex(gen);
  }

  async function withAuthorizedSession<T>(
    gen: number,
    fn: (activeSession: AccountSession, signal?: AbortSignal) => Promise<T>,
  ): Promise<T> {
    const activeSession = await ensureValidSession(gen);
    if (gen !== sessionGen) {
      throw new AccountTransportError('aborted', t('sessionChanged'));
    }

    const controller = trackController(sessionControllers);
    try {
      return await fn(activeSession, controller?.signal);
    } catch (err) {
      if (gen !== sessionGen) {
        throw new AccountTransportError('aborted', t('sessionChanged'));
      }
      if (!(err instanceof AccountTransportError) || err.kind !== 'auth') {
        throw err;
      }

      let refreshed: AccountSession;
      try {
        refreshed = await refreshWithMutex(gen, { failedAccessToken: activeSession.accessToken });
      } catch (refreshErr) {
        if (
          gen === sessionGen &&
          refreshErr instanceof AccountTransportError &&
          (refreshErr.kind === 'auth' || refreshErr.kind === 'forbidden')
        ) {
          let clearErr: unknown = null;
          if (sessionOrigin) {
            try {
              await clearTokenIfCurrent(sessionOrigin, () => gen === sessionGen);
            } catch (cErr) {
              clearErr = cErr;
            }
          }
          if (gen === sessionGen) {
            invalidateLocalSession(
              clearErr ? toUserErrorMessage(clearErr, t('authExpiredAndClearFailed')) : t('authExpired'),
            );
          }
        }
        throw refreshErr;
      }

      if (gen !== sessionGen) {
        throw new AccountTransportError('aborted', t('sessionChanged'));
      }

      const retryController = trackController(sessionControllers);
      try {
        return await fn(refreshed, retryController?.signal);
      } catch (retryErr) {
        if (
          gen === sessionGen &&
          retryErr instanceof AccountTransportError &&
          (retryErr.kind === 'auth' || retryErr.kind === 'forbidden')
        ) {
          let clearErr: unknown = null;
          if (sessionOrigin) {
            try {
              await clearTokenIfCurrent(sessionOrigin, () => gen === sessionGen);
            } catch (cErr) {
              clearErr = cErr;
            }
          }
          if (gen === sessionGen) {
            invalidateLocalSession(
              clearErr ? toUserErrorMessage(clearErr, t('authExpiredAndClearFailed')) : t('authExpired'),
            );
          }
        }
        throw retryErr;
      } finally {
        untrackController(sessionControllers, retryController);
      }
    } finally {
      untrackController(sessionControllers, controller);
    }
  }

  async function fetchAndApplyOverview(gen: number): Promise<RecoveryOverviewData> {
    if (gen !== sessionGen) {
      throw new AccountTransportError('aborted', t('sessionChanged'));
    }
    if (overviewInFlight && overviewInFlight.gen === gen) {
      return overviewInFlight.promise;
    }

    const { daziEndpoint } = requireConfigured();
    const promise = (async (): Promise<RecoveryOverviewData> => {
      const reply = await withAuthorizedSession(gen, (activeSession, signal) =>
        postRecoveryOverview(
          daziEndpoint,
          activeSession.accessToken,
          makeId(),
          activeSession.deviceId,
          { type: 'recoveryOverview' },
          {
            fetchImpl,
            timeoutMs,
            signal,
            sensitiveSecrets: [activeSession.refreshToken],
          },
        ),
      );

      if (gen !== sessionGen || !session || reply.data.currentDeviceId !== session.deviceId) {
        throw new AccountTransportError('aborted', t('sessionChanged'));
      }

      setState({
        overview: { ...reply.data, epoch: reply.epoch, serverDate: reply.serverDate },
        error: null,
      });
      return reply.data;
    })();

    const tracked = { gen, promise };
    overviewInFlight = tracked;
    try {
      return await promise;
    } finally {
      if (overviewInFlight === tracked) {
        overviewInFlight = null;
      }
    }
  }

  async function revalidateSessionOnForeground(gen: number): Promise<void> {
    if (gen !== sessionGen || !session) return;
    try {
      await fetchAndApplyOverview(gen);
    } catch (err) {
      if (gen !== sessionGen) return;
      if (err instanceof AccountTransportError && err.kind === 'aborted') return;
      const msg = toUserErrorMessage(err, t('refreshStatusFailed'));
      setState({ error: msg });
    }
  }

  const client: AccountClient = {
    getState(): AccountState {
      return state;
    },

    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    async restore(): Promise<void> {
      ensureAppStateSubscribed();
      const cfg = syncConfigured();
      if (!cfg.configured || !cfg.baseUrl || !cfg.accountEndpoint || !cfg.daziEndpoint) {
        setState({ restoring: false, error: null });
        return;
      }
      const restoreOrigin = cfg.baseUrl;
      if (session !== null) {
        return;
      }
      if (restoreInFlight && restoreInFlight.gen === sessionGen) {
        return restoreInFlight.promise;
      }

      const gen = sessionGen;
      let tracked!: { gen: number; promise: Promise<void> };
      const promise = (async (): Promise<void> => {
        setState({ restoring: true, error: null });
        try {
          const storedRefreshToken = await readTokenSerialized(restoreOrigin);
          if (gen !== sessionGen) return;

          if (!storedRefreshToken) {
            pendingOfflineRestore = false;
            setState({
              restoring: false,
              identity: null,
              overview: null,
              error: null,
            });
            return;
          }

          await refreshWithMutex(gen, { initialRefreshToken: storedRefreshToken });
          if (gen !== sessionGen) return;

          await fetchAndApplyOverview(gen);
        } catch (err) {
          if (gen !== sessionGen) return;
          if (err instanceof AccountTransportError && err.kind === 'aborted') return;

          if (err instanceof AccountTransportError && (err.kind === 'auth' || err.kind === 'forbidden')) {
            pendingOfflineRestore = false;
            let clearErr: unknown = null;
            try {
              await clearTokenIfCurrent(restoreOrigin, () => gen === sessionGen);
            } catch (cErr) {
              clearErr = cErr;
            }
            if (gen !== sessionGen) return;
            invalidateLocalSession(
              clearErr ? toUserErrorMessage(clearErr, t('authExpiredAndClearFailed')) : t('authExpired'),
            );
            return;
          }

          const isTransient =
            err instanceof AccountTransportError &&
            (err.kind === 'network' || err.kind === 'timeout' || err.kind === 'server');
          if (isTransient && !session) {
            pendingOfflineRestore = true;
          }
          setState({
            error: toUserErrorMessage(err, t('restoreStatusFailed')),
          });
        } finally {
          if (restoreInFlight === tracked) {
            restoreInFlight = null;
          }
          if (gen === sessionGen) {
            setState({ restoring: false });
          }
        }
      })();

      tracked = { gen, promise };
      restoreInFlight = tracked;
      return promise;
    },

    async requestCode(email: string, purpose: AccountCodePurpose): Promise<RequestCodeResult> {
      const { accountEndpoint } = requireConfigured();
      if (!VALID_PURPOSES.has(purpose)) {
        throw new Error(t('invalidPurpose'));
      }
      const cleanEmail = normalizeEmail(email);

      if (purpose === 'revoke') {
        const gen = sessionGen;
        if (!session) {
          throw new Error(t('loginBeforeRevokeCode'));
        }
        const op = startOp();
        setState({ error: null });
        try {
          return await withAuthorizedSession(gen, (activeSession, signal) =>
            postAccountCommand(
              accountEndpoint,
              { type: 'requestCode', email: cleanEmail, purpose: 'revoke' },
              {
                accessToken: activeSession.accessToken,
                fetchImpl,
                timeoutMs,
                signal,
                sensitiveSecrets: [activeSession.refreshToken],
              },
            ),
          );
        } catch (err) {
          const msg = toUserErrorMessage(err, t('sendCodeFailed'));
          if (gen === sessionGen) {
            setState({ error: msg });
          }
          throw new Error(msg);
        } finally {
          endOp(op);
        }
      }

      const flowSeq = verifySeq;
      const op = startOp();
      setState({ error: null });
      const controller = trackController(authFlowControllers);
      try {
        const res = await postAccountCommand(
          accountEndpoint,
          { type: 'requestCode', email: cleanEmail, purpose },
          {
            fetchImpl,
            timeoutMs,
            signal: controller?.signal,
          },
        );
        if (flowSeq !== verifySeq) {
          throw new AccountTransportError('aborted', t('loginCancelled'));
        }
        return res;
      } catch (err) {
        const msg = toUserErrorMessage(err, t('sendCodeFailed'));
        if (flowSeq === verifySeq) {
          setState({ error: msg });
        }
        throw new Error(msg);
      } finally {
        untrackController(authFlowControllers, controller);
        endOp(op);
      }
    },

    async verifyCode(challengeId: string, code: string): Promise<void> {
      ensureAppStateSubscribed();
      const { baseUrl, accountEndpoint } = requireConfigured();
      const cleanChallengeId = normalizeTokenInput(challengeId, 256, t('labelChallengeId'));
      const cleanCode = normalizeTokenInput(code, 32, t('labelCode'));
      const deviceInfo = getDeviceInfo();

      verifySeq += 1;
      const myVerifySeq = verifySeq;
      abortSet(authFlowControllers);

      const op = startOp();
      setState({ error: null });
      const controller = trackController(authFlowControllers);

      let nextSession: AccountSession;
      try {
        nextSession = await postAccountCommand(
          accountEndpoint,
          {
            type: 'verifyCode',
            challengeId: cleanChallengeId,
            code: cleanCode,
            deviceLabel: deviceInfo.deviceLabel,
            platform: deviceInfo.platform,
          },
          {
            fetchImpl,
            timeoutMs,
            signal: controller?.signal,
          },
        );
      } catch (err) {
        const msg = toUserErrorMessage(err, t('verifyCodeFailed'));
        if (myVerifySeq === verifySeq) {
          setState({ error: msg });
        }
        endOp(op);
        throw new Error(msg);
      } finally {
        untrackController(authFlowControllers, controller);
      }

      if (myVerifySeq !== verifySeq) {
        endOp(op);
        throw new Error(t('loginCancelledShort'));
      }

      // 切换账号或重新验证前先彻底隔离旧会话与所有在途请求，防止迟到回包泄漏
      sessionGen += 1;
      const nextGen = sessionGen;
      abortSet(sessionControllers);
      refreshInFlight = null;
      overviewInFlight = null;
      restoreInFlight = null;
      pendingOfflineRestore = false;
      session = null;
      setState({
        restoring: false,
        identity: null,
        overview: null,
        error: null,
      });

      try {
        await writeTokenIfCurrent(
          baseUrl,
          nextSession.refreshToken,
          () => nextGen === sessionGen && myVerifySeq === verifySeq,
        );
      } catch (err) {
        if (err instanceof AccountTransportError && err.kind === 'aborted') {
          endOp(op);
          throw new Error(t('loginCancelledShort'));
        }
        const msg = toUserErrorMessage(err, t('saveCredentialsRetry'));
        if (nextGen === sessionGen && myVerifySeq === verifySeq) {
          await clearTokenIfCurrent(baseUrl, () => nextGen === sessionGen && myVerifySeq === verifySeq).catch(() => {});
          if (nextGen === sessionGen && myVerifySeq === verifySeq) {
            setState({ identity: null, overview: null, error: msg });
          }
        }
        endOp(op);
        throw new Error(msg);
      }

      if (nextGen !== sessionGen || myVerifySeq !== verifySeq) {
        endOp(op);
        throw new Error(t('loginCancelledShort'));
      }

      session = nextSession;
      sessionOrigin = baseUrl;
      setState({
        identity: identityOf(nextSession),
        overview: null,
        error: null,
      });

      try {
        await fetchAndApplyOverview(nextGen);
      } catch (err) {
        const msg = toUserErrorMessage(err, t('loggedInOverviewFailed'));
        if (nextGen === sessionGen) {
          setState({ error: msg });
        }
        throw new Error(msg);
      } finally {
        endOp(op);
      }
    },

    async nest(request, guard) {
      const gen = sessionGen;
      const { baseUrl } = requireConfigured();
      const result = await withAuthorizedSession(gen, (active, signal) => {
        guard?.();
        return postAccountNest(baseUrl + '/v3/nests', active.accessToken, request, {
          signal,
          fetchImpl,
          timeoutMs,
          sensitiveSecrets: [active.refreshToken],
        });
      });
      if (gen !== sessionGen) throw new AccountTransportError('aborted', t('accountSwitched'));
      // A read already in flight may have taken its snapshot before the mutation.
      if (overviewInFlight?.gen === gen) await overviewInFlight.promise.catch(() => {});
      if (gen !== sessionGen) throw new AccountTransportError('aborted', t('accountSwitched'));
      return result;
    },
    async recovery(request, guard) {
      const gen = sessionGen;
      const { daziEndpoint } = requireConfigured();
      const result = await withAuthorizedSession(gen, (active, signal) => {
        guard?.();
        return postRecoveryCommand(daziEndpoint, active.accessToken, request, {
          signal,
          fetchImpl,
          timeoutMs,
          sensitiveSecrets: [active.refreshToken],
        });
      });
      if (gen !== sessionGen) throw new AccountTransportError('aborted', t('accountSwitched'));
      return result;
    },
    async refreshOverview(): Promise<void> {
      requireConfigured();
      const gen = sessionGen;
      if (!session) {
        throw new Error(t('loginBeforeOverview'));
      }
      const op = startOp();
      setState({ error: null });
      try {
        await fetchAndApplyOverview(gen);
      } catch (err) {
        const msg = toUserErrorMessage(err, t('refreshOverviewFailed'));
        if (gen === sessionGen) {
          setState({ error: msg });
        }
        throw new Error(msg);
      } finally {
        endOp(op);
      }
    },

    async revokeDevice(targetDeviceId: string, challengeId: string, code: string): Promise<void> {
      const { accountEndpoint } = requireConfigured();
      const gen = sessionGen;
      if (!session) {
        throw new Error(t('loginBeforeManageDevices'));
      }
      const cleanTargetId = normalizeTokenInput(targetDeviceId, 128, t('labelTargetDevice'));
      const cleanChallengeId = normalizeTokenInput(challengeId, 256, t('labelChallengeId'));
      const cleanCode = normalizeTokenInput(code, 32, t('labelCode'));

      if (cleanTargetId === session.deviceId) {
        throw new Error(t('cannotRevokeCurrentDevice'));
      }

      const op = startOp();
      setState({ error: null });
      try {
        await withAuthorizedSession(gen, (activeSession, signal) =>
          postAccountCommand(
            accountEndpoint,
            {
              type: 'revokeDevice',
              targetDeviceId: cleanTargetId,
              challengeId: cleanChallengeId,
              code: cleanCode,
            },
            {
              accessToken: activeSession.accessToken,
              fetchImpl,
              timeoutMs,
              signal,
              sensitiveSecrets: [activeSession.refreshToken],
            },
          ),
        );

        if (gen !== sessionGen) {
          throw new AccountTransportError('aborted', t('sessionChanged'));
        }

        // 撤销成功后刷新设备与概览列表；若后续只读刷新遇瞬时网络问题，不把已成功撤销误报为失败
        try {
          await fetchAndApplyOverview(gen);
        } catch (overviewErr) {
          if (gen !== sessionGen) {
            throw new AccountTransportError('aborted', t('sessionChanged'));
          }
          if (overviewErr instanceof AccountTransportError && overviewErr.kind === 'auth') {
            throw overviewErr;
          }
          if (state.overview) {
            const now = getNow();
            setState({
              overview: {
                ...state.overview,
                devices: state.overview.devices.map((d) =>
                  d.deviceId === cleanTargetId ? { ...d, role: 'revoked', revokedAt: now } : d,
                ),
              },
              error: null,
            });
          }
        }
      } catch (err) {
        const msg = toUserErrorMessage(err, t('revokeDeviceFailed'));
        if (gen === sessionGen) {
          setState({ error: msg });
        }
        throw new Error(msg);
      } finally {
        endOp(op);
      }
    },

    async logout(): Promise<void> {
      const cfg = syncConfigured();
      // An expired access token cannot revoke a still-live device or its push subscription.
      if (session && (session.expiresAt <= getNow() || refreshInFlight)) {
        const gen = sessionGen;
        await refreshWithMutex(gen).catch(() => undefined);
        if (gen !== sessionGen) return;
      }
      const tokenToRevoke = session?.accessToken ?? null;
      const refreshToProtect = session?.refreshToken ?? null;
      const originToClear = sessionOrigin ?? cfg.baseUrl;

      verifySeq += 1;
      const myLogoutVerifySeq = verifySeq;
      abortSet(authFlowControllers);
      invalidateLocalSession(null);
      const myLogoutGen = sessionGen;

      let localClearError: unknown = null;
      if (originToClear) {
        try {
          await clearTokenIfCurrent(originToClear, () => myLogoutGen === sessionGen && myLogoutVerifySeq === verifySeq);
        } catch (err) {
          localClearError = err;
        }
      }

      let serverLogoutError: unknown = null;
      if (tokenToRevoke && cfg.configured && cfg.accountEndpoint) {
        try {
          await postAccountCommand(
            cfg.accountEndpoint,
            { type: 'logout' },
            {
              accessToken: tokenToRevoke,
              fetchImpl,
              timeoutMs,
              sensitiveSecrets: refreshToProtect ? [refreshToProtect] : [],
            },
          );
        } catch (err) {
          // 若服务端已判定令牌失效（401），视为服务端会话已不可用；仅记录网络或 5xx 异常
          if (!(err instanceof AccountTransportError && err.kind === 'auth')) {
            serverLogoutError = err;
          }
        }
      }

      if (localClearError && serverLogoutError) {
        const msg = t('logoutBothFailed', {
          local: toUserErrorMessage(localClearError, t('clearLocalCredentialsFailed')),
          server: toUserErrorMessage(serverLogoutError, t('serverLogoutFailed')),
        });
        if (myLogoutGen === sessionGen) {
          setState({ error: msg });
        }
        throw new Error(msg);
      }
      if (localClearError) {
        const msg = toUserErrorMessage(localClearError, t('clearLocalCredentialsRetry'));
        if (myLogoutGen === sessionGen) {
          setState({ error: msg });
        }
        throw new Error(msg);
      }
      if (serverLogoutError) {
        const msg = toUserErrorMessage(serverLogoutError, t('localClearedServerFailed'));
        if (myLogoutGen === sessionGen) {
          setState({ error: msg });
        }
        throw new Error(msg);
      }
    },
  };

  return client;
}

export const accountClient: AccountClient = createAccountClient();

export function useAccountState(client: Pick<AccountClient, 'subscribe' | 'getState'> = accountClient): AccountState {
  return useSyncExternalStore(
    (listener) => client.subscribe(listener),
    () => client.getState(),
    () => client.getState(),
  );
}
