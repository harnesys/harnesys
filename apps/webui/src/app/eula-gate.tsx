import { type ReactNode, useEffect, useState } from 'react';
import { dismissSplash } from '@/app/splash';
import { EulaConsentScreen } from '@/features/eula/ui/eula-consent-screen';
import { ApiError } from '@/shared/api/client';
import { type DesktopDiagnostics, getDesktopDiagnostics } from '@/shared/api/desktop-diagnostics';
import { type EulaStatus, getEulaStatus } from '@/shared/api/eula';
import { Button } from '@/shared/ui/button';

type GateState = 'checking' | 'agreed' | 'required' | 'unreachable';

const BOOT_RETRY_ATTEMPTS = 40;
const BOOT_RETRY_BASE_MS = 200;
const BOOT_RETRY_MAX_MS = 1000;

function bootBackoff(attempt: number): number {
  return Math.min(BOOT_RETRY_BASE_MS * (attempt + 1), BOOT_RETRY_MAX_MS);
}

function isHostBooting(error: unknown): boolean {
  return error instanceof ApiError ? error.status >= 500 : true;
}

async function getEulaStatusWhenHostReady(): Promise<EulaStatus> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await getEulaStatus();
    } catch (error) {
      if (!isHostBooting(error) || attempt >= BOOT_RETRY_ATTEMPTS) {
        throw error;
      }
      await new Promise<void>((resolve) => {
        window.setTimeout(resolve, bootBackoff(attempt));
      });
    }
  }
}

export function EulaGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<GateState>('checking');
  const [status, setStatus] = useState<EulaStatus | null>(null);
  const [diagnostics, setDiagnostics] = useState<DesktopDiagnostics | null>(null);
  const [_attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (state === 'checking') {
      return;
    }
    dismissSplash();
  }, [state]);

  useEffect(() => {
    if (state !== 'unreachable') {
      return;
    }
    let cancelled = false;
    void getDesktopDiagnostics().then((next) => {
      if (!cancelled) {
        setDiagnostics(next);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [state]);

  useEffect(() => {
    if (state !== 'checking') {
      return;
    }
    let cancelled = false;
    const run = async () => {
      try {
        const next = await getEulaStatusWhenHostReady();
        if (cancelled) {
          return;
        }
        setStatus(next);
        setState(next.consent ? 'agreed' : 'required');
      } catch {
        if (!cancelled) {
          setState('unreachable');
        }
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [state]);

  if (state === 'checking') {
    return null;
  }
  if (state === 'unreachable') {
    return (
      <div className="flex min-h-svh flex-col items-center justify-center gap-3 bg-background px-6 text-center text-foreground">
        <p className="font-medium">Cannot reach the Harnesys service</p>
        <p className="max-w-sm text-muted-foreground text-sm">
          The local service did not answer while checking the license agreement.
        </p>
        {diagnostics?.logPath ? (
          <div className="flex w-full max-w-2xl flex-col gap-2 text-left">
            <p className="text-muted-foreground text-xs">
              Host log: <code className="break-all font-mono">{diagnostics.logPath}</code>
            </p>
            {diagnostics.tail ? (
              <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-md border bg-muted/30 p-3 text-left text-xs">
                {diagnostics.tail}
              </pre>
            ) : (
              <p className="text-muted-foreground text-xs">No host log output was recorded.</p>
            )}
          </div>
        ) : null}
        <Button
          variant="outline"
          onClick={() => {
            setAttempt((value) => value + 1);
            setState('checking');
          }}
        >
          Retry
        </Button>
      </div>
    );
  }
  if (state === 'required' && status) {
    return (
      <EulaConsentScreen
        agreementId={status.agreement.id}
        version={status.agreement.version}
        onAccepted={() => setState('agreed')}
      />
    );
  }
  return children;
}
