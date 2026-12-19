import { emit, emitTo, listen } from '@tauri-apps/api/event';
import { env } from '@/shared/config/env';
import { isAssistantDesktopWindow, isMainDesktopWindow } from '@/shared/lib/desktop-window';

const SESSION_REQUEST_EVENT = 'harnesys://session-request';
const SESSION_GRANT_EVENT = 'harnesys://session-grant';
const SESSION_DENIED_EVENT = 'harnesys://session-denied';
const SESSION_REVOKED_EVENT = 'harnesys://session-revoked';
const BROKER_TIMEOUT_MS = 8000;

interface PendingBrokerRequest {
  resolve: (ok: boolean) => void;
  timer: ReturnType<typeof setTimeout>;
}

interface SessionRequestPayload {
  requestId?: unknown;
  forceRefresh?: unknown;
}

interface SessionGrantPayload {
  requestId?: unknown;
  accessToken?: unknown;
}

interface SessionDeniedPayload {
  requestId?: unknown;
}

export interface SessionBridgeHooks {
  getAccessToken: () => string | null;
  setAccessTokenFromBroker: (token: string) => void;
  onBrokerRevoked: () => void;
  refreshMainSession: () => Promise<boolean>;
  hasStoredRefresh: () => boolean;
}

const pendingBrokerRequests = new Map<string, PendingBrokerRequest>();
let sessionBridgePromise: Promise<void> | null = null;
let hooks: SessionBridgeHooks | null = null;

export function configureSessionBridge(next: SessionBridgeHooks): void {
  hooks = next;
}

function newRequestId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }
}

function resolvePendingGrant(payload: SessionGrantPayload): void {
  if (typeof payload.accessToken !== 'string' || payload.accessToken.length === 0) {
    return;
  }
  const requestId = typeof payload.requestId === 'string' ? payload.requestId : null;
  if (requestId) {
    const pending = pendingBrokerRequests.get(requestId);
    if (pending) {
      pendingBrokerRequests.delete(requestId);
      clearTimeout(pending.timer);
      pending.resolve(true);
    }
  } else {
    for (const [id, pending] of pendingBrokerRequests) {
      pendingBrokerRequests.delete(id);
      clearTimeout(pending.timer);
      pending.resolve(true);
    }
  }
  hooks?.setAccessTokenFromBroker(payload.accessToken);
}

function resolvePendingDenial(payload: SessionDeniedPayload): void {
  const requestId = typeof payload.requestId === 'string' ? payload.requestId : null;
  if (requestId) {
    const pending = pendingBrokerRequests.get(requestId);
    if (!pending) {
      return;
    }
    pendingBrokerRequests.delete(requestId);
    clearTimeout(pending.timer);
    pending.resolve(false);
    return;
  }
  for (const [id, pending] of pendingBrokerRequests) {
    pendingBrokerRequests.delete(id);
    clearTimeout(pending.timer);
    pending.resolve(false);
  }
}

function rejectAllPending(): void {
  for (const [id, pending] of pendingBrokerRequests) {
    pendingBrokerRequests.delete(id);
    clearTimeout(pending.timer);
    pending.resolve(false);
  }
}

async function emitSessionEvent(event: string, payload: unknown): Promise<void> {
  if (!env.isTauri) {
    return;
  }
  try {
    await emit(event, payload);
  } catch {
    // A missing event bridge must not break browser/standalone sessions.
  }
}

export function broadcastSessionGrant(accessToken: string): void {
  if (!isMainDesktopWindow() || !accessToken) {
    return;
  }
  void emitSessionEvent(SESSION_GRANT_EVENT, { accessToken });
}

export function broadcastSessionRevoked(): void {
  if (!isMainDesktopWindow()) {
    return;
  }
  void emitSessionEvent(SESSION_REVOKED_EVENT, null);
}

async function handleMainSessionRequest(payload: SessionRequestPayload): Promise<void> {
  const requestId = typeof payload.requestId === 'string' ? payload.requestId : null;
  const forceRefresh = payload.forceRefresh === true;
  let token = hooks?.getAccessToken() ?? null;
  if (forceRefresh || (!token && (hooks?.hasStoredRefresh() ?? false))) {
    const ok = (await hooks?.refreshMainSession()) ?? false;
    token = ok ? (hooks?.getAccessToken() ?? null) : null;
  }
  if (token) {
    await emit(SESSION_GRANT_EVENT, { requestId, accessToken: token });
    return;
  }
  await emit(SESSION_DENIED_EVENT, { requestId });
}

async function ensureSessionBridge(): Promise<void> {
  if (!env.isTauri) {
    return;
  }
  if (!sessionBridgePromise) {
    sessionBridgePromise = (async () => {
      if (isAssistantDesktopWindow()) {
        await listen<SessionGrantPayload>(SESSION_GRANT_EVENT, (event) => {
          resolvePendingGrant(event.payload ?? {});
        });
        await listen<SessionDeniedPayload>(SESSION_DENIED_EVENT, (event) => {
          resolvePendingDenial(event.payload ?? {});
        });
        await listen(SESSION_REVOKED_EVENT, () => {
          rejectAllPending();
          hooks?.onBrokerRevoked();
        });
        return;
      }
      if (isMainDesktopWindow()) {
        await listen<SessionRequestPayload>(SESSION_REQUEST_EVENT, (event) => {
          void handleMainSessionRequest(event.payload ?? {});
        });
      }
    })().catch(() => {
      sessionBridgePromise = null;
    });
  }
  await sessionBridgePromise;
}

/** Installs cross-window session relay listeners. Safe to call repeatedly. */
export function installDesktopSessionBridge(): Promise<void> {
  return ensureSessionBridge();
}

export function requestSessionFromMain(forceRefresh = false): Promise<boolean> {
  if (!env.isTauri || !isAssistantDesktopWindow()) {
    return Promise.resolve(false);
  }
  return ensureSessionBridge().then(
    () =>
      new Promise<boolean>((resolve) => {
        const requestId = newRequestId();
        const timer = setTimeout(() => {
          pendingBrokerRequests.delete(requestId);
          resolve(false);
        }, BROKER_TIMEOUT_MS);
        pendingBrokerRequests.set(requestId, { resolve, timer });
        void emitTo('main', SESSION_REQUEST_EVENT, { requestId, forceRefresh }).catch(() => {
          const pending = pendingBrokerRequests.get(requestId);
          if (!pending) {
            return;
          }
          pendingBrokerRequests.delete(requestId);
          clearTimeout(timer);
          pending.resolve(false);
        });
      }),
  );
}
