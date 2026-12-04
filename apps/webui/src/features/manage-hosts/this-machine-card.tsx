import type { FleetNode } from '@harnesys/contracts';
import type { MachineOrgEntry } from '@harnesys/studio-shared';
import { LogOutIcon, MonitorIcon } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { RowChip } from '@/shared/ui/capability-rows';
import { EntityIconTile } from '@/shared/ui/entity-card';
import { PromotePanel } from './promote-panel';

interface ThisMachineCardProps {
  orgId: string;
  entry: MachineOrgEntry | undefined;
  version: string;
  relayUrl: string | null;
  isRelay: boolean;
  nodes: FleetNode[];
  localNodeId: string | null;
  onLeave: () => void;
  onError: (message: string) => void;
  leaveBusy: boolean;
}

export function ThisMachineCard({
  orgId,
  entry,
  version,
  relayUrl,
  isRelay,
  nodes,
  localNodeId,
  onLeave,
  onError,
  leaveBusy,
}: ThisMachineCardProps) {
  const localNode = nodes.find((node) => node.id === localNodeId);
  const name = localNode?.name ?? entry?.name ?? 'This machine';

  return (
    <section
      className="flex flex-col gap-3 rounded-xl border bg-card p-4 ring-1 ring-foreground/5"
      data-testid="hosts-this-machine"
    >
      <div className="flex flex-wrap items-center gap-3">
        <EntityIconTile tone="accent">
          <MonitorIcon />
        </EntityIconTile>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate font-medium text-sm">{name}</span>
            <RowChip tone={isRelay ? 'accent' : 'neutral'} testId="hosts-this-role">
              {isRelay ? 'Relay' : 'Worker'}
            </RowChip>
            <span className="text-muted-foreground text-xs">This machine</span>
          </div>
          <p className="break-all font-mono text-muted-foreground text-xs">
            {relayUrl ?? 'Relay address not known yet'} · v{version}
          </p>
        </div>
        {isRelay ? null : (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-destructive hover:text-destructive"
            disabled={leaveBusy}
            onClick={onLeave}
            data-testid="hosts-leave-org"
          >
            <LogOutIcon className="size-3.5" />
            Leave organization
          </Button>
        )}
      </div>
      {isRelay ? <PromotePanel orgId={orgId} isRelay nodes={nodes} onError={onError} /> : null}
    </section>
  );
}
