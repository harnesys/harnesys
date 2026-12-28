import { type ReactNode, useEffect, useState } from 'react';
import { appRouter } from '@/app/router';
import { SessionOfflineBanner } from '@/app/session-offline-banner';
import {
  bindUnauthenticatedRouterGuard,
  type GateState,
  resolveInitialGateState,
  type SessionGateRouter,
} from '@/app/session-redirect';
import { dismissSplash } from '@/app/splash';
import {
  getAccess,
  getLastRefreshOutcome,
  hasStoredRefresh,
  notifySessionDead,
  sessionOwnerStatus,
  sessionRefresh,
  subscribeSessionDead,
  subscribeSessionReady,
} from '@/shared/api/session';
import { isAssistantDesktopWindow } from '@/shared/lib/desktop-window';

export function SessionGate({
  children,
  router = appRouter,
}: {
  children: ReactNode;
  router?: SessionGateRouter;
}) {
  const assistantWindow = isAssistantDesktopWindow();
  const [state, setState] = useState<GateState>(() => (getAccess() ? 'ready' : 'checking'));

  useEffect(() => {
    if (state !== 'checking') {
      return;
    }
    let cancelled = false;
    void resolveInitialGateState({
      assistantWindow,
      refresh: () => sessionRefresh(),
      hasStoredRefresh,
      getLastRefreshOutcome,
      ownerStatus: sessionOwnerStatus,
    }).then((nextState) => {
      if (!cancelled) {
        setState(nextState);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [state, assistantWindow]);

  useEffect(
    () =>
      subscribeSessionReady(() => {
        setState('ready');
      }),
    [],
  );

  useEffect(
    () =>
      subscribeSessionDead(() => {
        setState((current) => (current === 'checking' || current === 'signup' ? current : 'login'));
      }),
    [],
  );

  useEffect(() => {
    if (assistantWindow || (state !== 'login' && state !== 'signup')) {
      return;
    }
    return bindUnauthenticatedRouterGuard(router, state);
  }, [state, assistantWindow, router]);

  useEffect(() => {
    if (state !== 'offline' || typeof window === 'undefined') {
      return;
    }
    const handleOnline = () => {
      setState('checking');
    };
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('online', handleOnline);
    };
  }, [state]);

  // An assistant window waits for the main window to sign in / recover the
  // session. Retry periodically so a missed broadcast still recovers.
  useEffect(() => {
    if (!assistantWindow || (state !== 'login' && state !== 'signup')) {
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const poll = async () => {
      if (cancelled) {
        return;
      }
      const ok = await sessionRefresh();
      if (cancelled) {
        return;
      }
      if (ok) {
        setState('ready');
        return;
      }
      timer = setTimeout(() => {
        void poll();
      }, 2000);
    };
    timer = setTimeout(() => {
      void poll();
    }, 1500);
    return () => {
      cancelled = true;
      if (timer) {
        clearTimeout(timer);
      }
    };
  }, [state, assistantWindow]);

  useEffect(() => {
    if (state === 'checking') {
      return;
    }
    dismissSplash();
  }, [state]);

  if (state === 'checking') {
    return null;
  }
  if (state === 'offline') {
    return (
      <SessionOfflineBanner
        onRetry={() => {
          setState('checking');
        }}
        onSignInAgain={() => {
          notifySessionDead();
        }}
      />
    );
  }
  if (assistantWindow && (state === 'login' || state === 'signup')) {
    return <AssistantSignedOut />;
  }
  return children;
}

function AssistantSignedOut() {
  const openMain = () => {
    void import('@tauri-apps/api/core')
      .then(({ invoke }) => invoke('focus_main_window'))
      .catch(() => undefined);
  };
  return (
    <div className="flex h-svh w-full flex-col items-center justify-center gap-3 bg-background px-6 text-center text-foreground">
      <p className="font-medium">Sign in to Harnesys</p>
      <p className="max-w-xs text-muted-foreground text-sm">
        This agent window uses the session from the main Harnesys window. Sign in there and this
        window will open automatically.
      </p>
      <button
        type="button"
        className="rounded-md border px-3 py-1.5 text-sm transition-colors hover:bg-muted"
        onClick={openMain}
      >
        Open Harnesys
      </button>
    </div>
  );
}
