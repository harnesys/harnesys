import type { HostView, Source } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { PlusIcon } from 'lucide-react';
import { openAddSourceDialog } from '@/features/attach-source';
import { listSourcesQuery } from '@/shared/api/sources';
import { Button } from '@/shared/ui/button';
import { RowChip } from '@/shared/ui/capability-rows';
import { SettingsEmpty } from '@/shared/ui/settings-kit';

interface HostSheetSourcesProps {
  orgId: string;
  host: HostView;
}

export function HostSheetSources({ orgId, host }: HostSheetSourcesProps) {
  const connectionId = host.connection?.id;
  const nodeId = host.node?.id;
  const { data } = useQuery({
    ...listSourcesQuery(orgId),
    enabled: Boolean(orgId && (connectionId || nodeId)),
  });
  const sources = (data?.sources ?? []).filter((source) =>
    belongsToHost(source, connectionId, nodeId),
  );
  const canAdd = Boolean(nodeId || connectionId);

  const addSource = () => {
    if (nodeId) {
      void openAddSourceDialog({ hostId: nodeId });
      return;
    }
    if (connectionId) {
      void openAddSourceDialog({ connectionId });
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <p className="font-medium text-sm">
          Sources from this host
          <span className="ml-1.5 font-mono text-muted-foreground text-xs tabular-nums">
            {sources.length}
          </span>
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!canAdd}
          onClick={addSource}
          data-testid="host-sheet-add-source"
        >
          <PlusIcon className="size-3.5" />
          Add source from this host
        </Button>
      </div>
      {sources.length === 0 ? (
        <SettingsEmpty
          title="No sources yet"
          description="Folders attached from this host appear here."
          testId="host-sheet-sources-empty"
        />
      ) : (
        <ul className="flex flex-col divide-y divide-border/60 rounded-lg border">
          {sources.map((source) => (
            <li key={source.id} className="flex flex-col gap-1 px-3 py-2.5">
              <div className="flex min-w-0 items-center gap-2">
                <span className="truncate text-sm">{source.name}</span>
                <RowChip tone={source.distribution.kind === 'ssh' ? 'info' : 'ok'}>
                  {source.distribution.kind === 'ssh' ? 'SSH' : 'Fleet node'}
                </RowChip>
              </div>
              <span className="break-all font-mono text-muted-foreground text-xs">
                {sourcePath(source)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function belongsToHost(
  source: Source,
  connectionId: string | undefined,
  nodeId: string | undefined,
): boolean {
  if (
    connectionId &&
    source.distribution.kind === 'ssh' &&
    source.distribution.connectionId === connectionId
  ) {
    return true;
  }
  return Boolean(
    nodeId && source.distribution.kind === 'host-bound' && source.distribution.hostId === nodeId,
  );
}

function sourcePath(source: Source): string {
  if (source.distribution.kind === 'ssh') {
    return source.distribution.remotePath;
  }
  if (source.distribution.kind === 'host-bound') {
    return 'Local folder on the fleet node';
  }
  return 'Cloud folder';
}
