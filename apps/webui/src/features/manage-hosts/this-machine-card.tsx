import type { FleetNode } from '@harnesys/contracts';
import type { MachineOrgEntry } from '@harnesys/studio-shared';
import { LogOutIcon, PlusIcon } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { RowChip } from '@/shared/ui/capability-rows';
import { SettingsSection } from '@/shared/ui/settings-kit';
import { PromotePanel } from './promote-panel';

interface ThisMachineCardProps {
  orgId: string;
  entry: MachineOrgEntry | undefined;
  version: string;
  relayUrl: string | null;
  isRelay: boolean;
  nodes: FleetNode[];
  localNodeId: string | null;
  onInvite: () => void;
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
  onInvite,
  onLeave,
  onError,
  leaveBusy,
}: ThisMachineCardProps) {
  const localNode = nodes.find((node) => node.id === localNodeId);
  const name = localNode?.name ?? entry?.name ?? 'This machine';

  return (
    <SettingsSection label="This machine" testId="hosts-this-machine">
      <div className="flex flex-col gap-3 rounded-xl border bg-card p-4 ring-1 ring-foreground/5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="truncate font-medium text-sm">{name}</span>
              <RowChip tone={isRelay ? 'accent' : 'neutral'} testId="hosts-this-role">
                {isRelay ? 'Relay' : 'Worker'}
              </RowChip>
              <span className="text-muted-foreground text-xs tabular-nums">v{version}</span>
            </div>
            <p className="break-all font-mono text-muted-foreground text-xs">
              {relayUrl ?? 'Relay address not known yet'}
            </p>
          </div>
          {isRelay ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onInvite}
              data-testid="hosts-invite-open"
            >
              <PlusIcon className="size-3.5" />
              Invite a worker
            </Button>
          ) : (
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
      </div>
    </SettingsSection>
  );
}
