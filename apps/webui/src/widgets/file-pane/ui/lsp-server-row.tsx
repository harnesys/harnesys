import type { OrgLspEntry, OrgLspListResponse } from '@harnesys/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { PauseIcon, PlayIcon, RotateCwIcon } from 'lucide-react';
import { useState } from 'react';
import { notifyLspServersChanged } from '@/features/lsp-bridge';
import {
  enableOrgLspServer,
  orgLspQueryKey,
  restartOrgLspServer,
  sourceLspQueryKey,
  stopOrgLspServer,
} from '@/shared/api/org-lsp';
import { cn } from '@/shared/lib/utils';
import { toast } from '@/shared/ui/toast';
import type { LspServerDisplay } from './lsp-status-display';

type ServerAction = 'restart' | 'stop' | 'enable';

const ACTION_TITLES: Record<ServerAction, string> = {
  restart: 'LSP server restarted',
  stop: 'LSP server stopped',
  enable: 'LSP server enabled',
};

interface LspServerRowProps {
  orgId: string;
  sourceId?: string;
  server: OrgLspEntry;
  display: LspServerDisplay;
  manageable: boolean;
}

export function LspServerRow({ orgId, sourceId, server, display, manageable }: LspServerRowProps) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const run = async (action: ServerAction) => {
    setBusy(true);
    try {
      let result: OrgLspListResponse;
      if (action === 'restart') {
        result = await restartOrgLspServer(orgId, server.serverId);
      } else if (action === 'stop') {
        result = await stopOrgLspServer(orgId, server.serverId);
      } else {
        result = await enableOrgLspServer(orgId, server.serverId);
      }
      queryClient.setQueryData(orgLspQueryKey(orgId), result);
      if (sourceId) {
        void queryClient.invalidateQueries({ queryKey: sourceLspQueryKey(orgId, sourceId) });
      }
      notifyLspServersChanged();
      toast.add({ title: ACTION_TITLES[action], description: server.serverId });
    } catch (error) {
      toast.add({
        title: 'LSP action failed',
        description: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setBusy(false);
    }
  };
  const toggleTitle = server.disabled
    ? `Enable ${display.label}`
    : `Stop ${display.label} (disable)`;
  return (
    <div
      data-testid={`lsp-file-server-${server.serverId}`}
      title={display.title}
      className="flex items-center gap-1.5 px-1.5 py-1 text-xs"
    >
      <span className={cn('size-1.5 shrink-0 rounded-full', display.dotClass)} />
      <span className="min-w-0 flex-1 truncate">{display.label}</span>
      <span className="shrink-0 text-[11px] text-muted-foreground">{display.roleLabel}</span>
      <span className="shrink-0 text-muted-foreground">{display.stateText}</span>
      {manageable ? (
        <>
          <button
            type="button"
            title={`Restart ${display.label}`}
            aria-label={`Restart ${display.label}`}
            data-testid={`lsp-server-restart-${server.serverId}`}
            disabled={busy}
            onClick={() => void run('restart')}
            className="shrink-0 rounded-sm p-0.5 hover:text-foreground disabled:opacity-50"
          >
            <RotateCwIcon className={cn('size-3', busy && 'animate-spin')} />
          </button>
          <button
            type="button"
            title={toggleTitle}
            aria-label={toggleTitle}
            data-testid={`lsp-server-${server.disabled ? 'enable' : 'stop'}-${server.serverId}`}
            disabled={busy}
            onClick={() => void run(server.disabled ? 'enable' : 'stop')}
            className="shrink-0 rounded-sm p-0.5 hover:text-foreground disabled:opacity-50"
          >
            {server.disabled ? <PlayIcon className="size-3" /> : <PauseIcon className="size-3" />}
          </button>
        </>
      ) : null}
    </div>
  );
}
