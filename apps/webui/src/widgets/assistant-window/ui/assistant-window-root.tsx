import { useCallback, useEffect, useState } from 'react';
import { MemoryRouter } from 'react-router';
import { Providers } from '@/app/providers';
import {
  assistantWindowTarget,
  focusMainWindow,
  rebindAssistantWindow,
} from '@/features/desktop-shell';
import { useDesktopTitlebarMode } from '@/shared/lib/use-desktop-titlebar';
import { OverlayProvider } from '@/shared/services/overlay';
import { WindowControls } from '@/shared/ui/window-controls';
import { AssistantWindowPage } from './assistant-window-page';

type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; orgId: string; agentId: string }
  | { status: 'error'; message: string };

export function AssistantWindowRoot() {
  useDesktopTitlebarMode('modern');
  const [state, setState] = useState<LoadState>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    void assistantWindowTarget()
      .then((target) => {
        if (cancelled) {
          return;
        }
        if (!target) {
          setState({ status: 'error', message: 'This window has no agent binding.' });
          return;
        }
        setState({ status: 'ready', orgId: target.orgId, agentId: target.agentId });
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setState({
            status: 'error',
            message: error instanceof Error ? error.message : 'Could not resolve agent window.',
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const selectAgent = useCallback((nextOrgId: string, nextAgentId: string) => {
    setState((current) => {
      if (
        current.status === 'ready' &&
        current.orgId === nextOrgId &&
        current.agentId === nextAgentId
      ) {
        return current;
      }
      return { status: 'ready', orgId: nextOrgId, agentId: nextAgentId };
    });
    void rebindAssistantWindow(nextOrgId, nextAgentId).catch(() => undefined);
  }, []);

  if (state.status === 'loading') {
    return (
      <div className="h-svh w-full bg-background">
        <WindowControls />
      </div>
    );
  }
  if (state.status === 'error') {
    return (
      <div className="flex h-svh w-full flex-col items-center justify-center gap-3 bg-background px-6 text-center text-foreground">
        <WindowControls />
        <p className="font-medium">Agent window unavailable</p>
        <p className="text-muted-foreground text-sm">{state.message}</p>
        <button
          type="button"
          className="rounded-md border px-3 py-1.5 text-sm transition-colors hover:bg-muted"
          onClick={() => void focusMainWindow()}
        >
          Open Harnesys
        </button>
      </div>
    );
  }

  const windowKey = `${state.orgId}:${state.agentId}`;
  return (
    <Providers windowKind="assistant">
      <MemoryRouter
        key={windowKey}
        initialEntries={[
          `/o/${encodeURIComponent(state.orgId)}/assistant/${encodeURIComponent(state.agentId)}`,
        ]}
      >
        <OverlayProvider />
        <AssistantWindowPage
          key={windowKey}
          orgId={state.orgId}
          agentId={state.agentId}
          onSelectAgent={selectAgent}
        />
      </MemoryRouter>
    </Providers>
  );
}
