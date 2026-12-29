import { useQuery } from '@tanstack/react-query';
import { LockIcon, LogOutIcon, TriangleAlertIcon } from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { verifyScreenLock } from '@/shared/api/account-security';
import { subscribeScreenLockRequest } from '@/shared/api/screen-lock-flag';
import {
  getAccess,
  notifySessionDead,
  sessionLogout,
  subscribeSessionDead,
  subscribeSessionReset,
} from '@/shared/api/session';
import { currentUserQuery } from '@/shared/api/sessions';
import { cn } from '@/shared/lib/utils';
import { useShortcut } from '@/shared/services/shortcuts';
import { AppBackground } from '@/shared/ui/app-background';
import { AppLogo } from '@/shared/ui/app-logo';
import { Button } from '@/shared/ui/button';
import { Label } from '@/shared/ui/label';
import { useTheme } from '@/shared/ui/theme-provider';
import { UserAvatar } from '@/shared/ui/user-avatar';
import {
  SCREEN_ACTIVITY_STORAGE_KEY,
  SCREEN_LOCK_STORAGE_KEY,
  screenLockDue,
} from './screen-lock-timing';

function readActivity(now: number): number {
  const raw = sessionStorage.getItem(SCREEN_ACTIVITY_STORAGE_KEY);
  const parsed = raw ? Number(raw) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : now;
}

function writeActivity(now: number): void {
  sessionStorage.setItem(SCREEN_ACTIVITY_STORAGE_KEY, String(now));
}

export function ScreenLockOverlay({ children }: { children: ReactNode }) {
  const authed = getAccess() !== null;
  const user = useQuery({ ...currentUserQuery(), enabled: authed });
  const timeoutSec = user.data?.screenLockTimeoutSec ?? null;
  const [locked, setLocked] = useState(
    () => sessionStorage.getItem(SCREEN_LOCK_STORAGE_KEY) === '1',
  );
  const { background } = useTheme();
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pinFocused, setPinFocused] = useState(false);
  const pinRef = useRef<HTMLInputElement>(null);
  const failedPinRef = useRef<string | null>(null);

  useEffect(() => {
    const reset = subscribeSessionReset(() => {
      setLocked(sessionStorage.getItem(SCREEN_LOCK_STORAGE_KEY) === '1');
    });
    const dead = subscribeSessionDead(() => {
      sessionStorage.removeItem(SCREEN_LOCK_STORAGE_KEY);
      setLocked(false);
    });
    return () => {
      reset();
      dead();
    };
  }, []);

  useEffect(() => {
    if (authed && user.isSuccess && timeoutSec == null) {
      sessionStorage.removeItem(SCREEN_LOCK_STORAGE_KEY);
      setLocked(false);
    }
  }, [authed, timeoutSec, user.isSuccess]);

  useEffect(() => {
    if (!authed || timeoutSec == null || locked) {
      return;
    }
    const mark = () => {
      writeActivity(Date.now());
    };
    mark();
    const tick = () => {
      if (screenLockDue(readActivity(Date.now()), Date.now(), timeoutSec)) {
        sessionStorage.setItem(SCREEN_LOCK_STORAGE_KEY, '1');
        setLocked(true);
      }
    };
    const timer = window.setInterval(tick, 1000);
    const events = ['pointerdown', 'keydown', 'mousemove', 'wheel', 'touchstart'] as const;
    for (const event of events) {
      window.addEventListener(event, mark, { passive: true });
    }
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(timer);
      for (const event of events) {
        window.removeEventListener(event, mark);
      }
      document.removeEventListener('visibilitychange', tick);
    };
  }, [authed, timeoutSec, locked]);

  useEffect(() => {
    const root = document.getElementById('root');
    if (!root || !locked) {
      return;
    }
    root.setAttribute('inert', '');
    return () => {
      root.removeAttribute('inert');
    };
  }, [locked]);

  useEffect(() => {
    if (!locked || !authed) {
      return;
    }
    const timer = window.setTimeout(() => pinRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [locked, authed]);

  const lockNow = useCallback(() => {
    if (!authed || timeoutSec == null || locked) {
      return;
    }
    sessionStorage.setItem(SCREEN_LOCK_STORAGE_KEY, '1');
    setLocked(true);
  }, [authed, timeoutSec, locked]);

  useEffect(() => subscribeScreenLockRequest(lockNow), [lockNow]);

  useShortcut('screen.lock', lockNow, {
    enabled: authed && timeoutSec != null && !locked,
    allowInEditable: true,
    allowInModal: true,
  });

  const unlock = useCallback(async () => {
    if (busy || pin.length < 4) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await verifyScreenLock(pin);
      failedPinRef.current = null;
      sessionStorage.removeItem(SCREEN_LOCK_STORAGE_KEY);
      writeActivity(Date.now());
      setPin('');
      setLocked(false);
    } catch (err) {
      failedPinRef.current = pin;
      setError(err instanceof Error ? err.message : 'Unlock failed');
    } finally {
      setBusy(false);
    }
  }, [busy, pin]);

  useEffect(() => {
    if (!locked || busy || pin.length < 4 || pin === failedPinRef.current) {
      return;
    }
    const timer = window.setTimeout(() => void unlock(), pin.length >= 6 ? 0 : 500);
    return () => window.clearTimeout(timer);
  }, [locked, busy, pin, unlock]);

  const signOut = async () => {
    try {
      await sessionLogout();
    } finally {
      sessionStorage.removeItem(SCREEN_LOCK_STORAGE_KEY);
      notifySessionDead();
    }
  };

  const account = user.data;

  return (
    <>
      {children}
      {locked && authed
        ? createPortal(
            <div
              className="fixed inset-0 z-[80] overflow-hidden bg-background text-foreground"
              data-testid="screen-lock"
            >
              <AppBackground variant={background} />
              <div className="relative z-10 flex h-full flex-col">
                <header className="flex items-center justify-between px-6 pt-6 sm:px-10">
                  <div className="flex items-center gap-2.5">
                    <AppLogo className="size-6" />
                    <span className="font-semibold text-[1.05rem] tracking-[-0.02em]">
                      Harnesys
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-1.5 font-mono text-muted-foreground text-xs">
                    <LockIcon className="size-3.5 text-[#d4763c]" />
                    Locked
                  </span>
                </header>
                <main className="flex flex-1 items-center justify-center px-6 py-10 sm:px-10">
                  <div className="w-full max-w-xs">
                    <div className="flex items-center gap-3">
                      <UserAvatar
                        name={account?.name ?? 'Account'}
                        seed={account?.login}
                        src={account?.avatar}
                        color={account?.color}
                        size="lg"
                        className="ring-1 ring-border"
                      />
                      <div className="min-w-0">
                        <p className="truncate font-medium text-sm">
                          {account?.name ?? 'Your account'}
                        </p>
                        <p className="truncate text-muted-foreground text-xs">
                          {account?.login ?? 'Signed in'}
                        </p>
                      </div>
                    </div>
                    <h1 className="mt-8 font-semibold text-3xl tracking-[-0.03em]">
                      Screen locked
                    </h1>
                    <p className="mt-2.5 text-muted-foreground text-sm leading-relaxed">
                      Enter your 4–6 digit code to return to your workspace.
                    </p>
                    <form
                      className="mt-8 flex flex-col gap-5"
                      onSubmit={(event) => {
                        event.preventDefault();
                        void unlock();
                      }}
                    >
                      <div className="flex flex-col gap-2">
                        <Label htmlFor="screen-lock-pin">Unlock code</Label>
                        <div className="group relative">
                          <input
                            ref={pinRef}
                            id="screen-lock-pin"
                            inputMode="numeric"
                            autoComplete="off"
                            autoCapitalize="off"
                            spellCheck={false}
                            maxLength={6}
                            value={pin}
                            aria-label="Unlock code"
                            aria-invalid={Boolean(error)}
                            onFocus={() => setPinFocused(true)}
                            onBlur={() => setPinFocused(false)}
                            onChange={(event) => {
                              setError(null);
                              setPin(event.target.value.replace(/\D/g, '').slice(0, 6));
                            }}
                            data-testid="screen-lock-pin"
                            className="absolute inset-0 z-20 size-full cursor-text opacity-0"
                          />
                          <div aria-hidden="true" className="grid grid-cols-6 gap-2">
                            {Array.from({ length: 6 }, (_, index) => {
                              const digit = pin[index];
                              const active = pinFocused && index === pin.length;
                              return (
                                <div
                                  key={index}
                                  className={cn(
                                    'flex h-11 items-center justify-center rounded-lg border bg-card/60 font-mono text-lg transition-colors',
                                    digit
                                      ? 'border-foreground/25 text-foreground'
                                      : 'text-muted-foreground',
                                    active && 'border-[#d4763c] bg-card ring-4 ring-[#d4763c]/20',
                                    error && 'border-destructive/60',
                                  )}
                                >
                                  {digit ? (
                                    <span>{digit}</span>
                                  ) : (
                                    <span className="size-1.5 rounded-full bg-muted-foreground/30" />
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                      {error ? (
                        <p
                          role="alert"
                          className="flex items-start gap-2 text-destructive text-sm"
                          data-testid="screen-lock-error"
                        >
                          <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />
                          <span>{error}</span>
                        </p>
                      ) : null}
                      <div className="flex flex-col gap-2">
                        <Button
                          type="submit"
                          size="lg"
                          className="h-10 w-full bg-[#d4763c] font-semibold text-[#14161a] hover:bg-[#df8249]"
                          disabled={busy || pin.length < 4}
                          data-testid="screen-lock-unlock"
                        >
                          {busy ? 'Checking...' : 'Unlock'}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="lg"
                          className="h-10 w-full text-muted-foreground hover:text-foreground"
                          onClick={() => void signOut()}
                        >
                          <LogOutIcon className="size-4" />
                          Sign out
                        </Button>
                      </div>
                    </form>
                  </div>
                </main>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
