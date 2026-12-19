import { type ReactNode, useEffect, useState } from 'react';
import { appRouter } from '@/app/router';
import { dismissSplash } from '@/app/splash';
import {
  getAccess,
  sessionOwnerStatus,
  sessionRefresh,
  subscribeSessionDead,
  subscribeSessionReady,
} from '@/shared/api/session';
import { isAssistantDesktopWindow } from '@/shared/lib/desktop-window';

type GateState = 'checking' | 'login' | 'signup' | 'ready';

const PUBLIC_PATHS = new Set(['/accept']);

export function SessionGate({ children }: { children: ReactNode }) {
  const assistantWindow = isAssistantDesktopWindow();
  const [state, setState] = useState<GateState>(() => (getAccess() ? 'ready' : 'checking'));

  useEffect(() => {
    if (state !== 'checking') {
      return;
    }
    let cancelled = false;
    const run = async () => {
      const swapped = await sessionRefresh();
      if (cancelled) {
        return;
      }
      if (swapped) {
        setState('ready');
        return;
      }
      if (assistantWindow) {
        if (!cancelled) {
          setState('login');
        }
        return;
      }
      const ownerInitialized = await sessionOwnerStatus();
      if (!cancelled) {
        setState(ownerInitialized ? 'login' : 'signup');
      }
    };
    void run();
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
    if (assistantWindow || state === 'checking') {
      return;
    }
    if (
      state === 'login' &&
      appRouter.state.location.pathname !== '/login' &&
      !PUBLIC_PATHS.has(appRouter.state.location.pathname)
    ) {
      void appRouter.navigate('/login', { replace: true });
      return;
    }
    if (
      state === 'signup' &&
      appRouter.state.location.pathname !== '/signup' &&
      !PUBLIC_PATHS.has(appRouter.state.location.pathname)
    ) {
      void appRouter.navigate('/signup', { replace: true });
    }
  }, [state, assistantWindow]);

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
