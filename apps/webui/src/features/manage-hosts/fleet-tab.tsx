import type { HostView } from '@harnesys/contracts';
import { ArrowUpRightIcon, RotateCwIcon, ScrollTextIcon, Trash2Icon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/shared/ui/button';
import { RowChip } from '@/shared/ui/capability-rows';
import { SettingsEmpty } from '@/shared/ui/settings-kit';
import { StatusDot } from '@/shared/ui/status-dot';
import type { HostCardHandlers } from './host-card-handlers';
import { HostJobProgress } from './host-job-progress';
import {
  configSyncLabel,
  hostUpdateAvailable,
  nodeDotTone,
  nodeStatusKind,
  nodeStatusLabel,
} from './host-status';
import { useHostJob } from './use-host-job';

interface FleetTabProps {
  orgId: string;
  host: HostView;
  busy: boolean;
  handlers: HostCardHandlers;
}

export function FleetTab({ orgId, host, busy, handlers }: FleetTabProps) {
  const job = useHostJob(orgId, host.id, host.jobId ?? null);

  if (!host.connection && !host.node) {
    return (
      <SettingsEmpty
        title="Not a fleet node"
        description="Open an SSH connection to make this machine a fleet node."
        testId="fleet-tab-empty"
      />
    );
  }

  if (!host.connection && host.node) {
    return <FleetNodeOnly host={host} handlers={handlers} />;
  }

  if (!host.node) {
    return (
      <div className="flex flex-col gap-3" data-testid="fleet-tab-unlinked">
        <div className="flex flex-col gap-1 rounded-lg border p-3">
          <p className="font-medium text-sm">Not a fleet node</p>
          <p className="text-muted-foreground text-xs leading-relaxed">
            Install and pair a Harnesys worker over SSH. The wizard runs the doctor first, installs
            missing dependencies, starts the service, and links the node to this host.
          </p>
        </div>
        {host.jobId ? (
          <HostJobProgress job={job.data} loading={job.isPending} error={job.error ?? undefined} />
        ) : null}
        <div>
          <Button
            type="button"
            size="sm"
            disabled={busy}
            onClick={() => handlers.onMakeFleetNode(host)}
            data-testid="fleet-tab-provision"
          >
            {host.jobId ? 'View provisioning' : 'Make fleet node'}
          </Button>
        </div>
      </div>
    );
  }

  const node = host.node;
  if (!node) {
    return null;
  }
  const statusKind = nodeStatusKind(node.status);

  return (
    <div className="flex flex-col gap-3" data-testid="fleet-tab-linked">
      <div className="flex flex-col divide-y divide-border/60 rounded-lg border">
        <FactRow
          label="Status"
          value={
            <span className="flex items-center gap-1.5">
              <StatusDot tone={nodeDotTone(statusKind)} />
              {nodeStatusLabel(statusKind)}
            </span>
          }
        />
        <FactRow label="Role" value={node.role === 'relay' ? 'Relay' : 'Worker'} />
        <FactRow label="Installed version" value={host.installedVersion ?? 'Unknown'} />
        <FactRow
          label="Config sync"
          value={
            <span className="flex items-center gap-1.5">
              {configSyncLabel(node.sync)}
              {hostUpdateAvailable(host) ? <RowChip tone="danger">Update available</RowChip> : null}
            </span>
          }
        />
        <FactRow label="Connectivity" value={host.tunnel ? 'Reverse tunnel' : 'Direct'} />
        {host.tunnel ? (
          <FactRow label="Tunnel port" value={`${host.tunnel.remotePort} · ${host.tunnel.state}`} />
        ) : null}
      </div>

      <div className="flex flex-wrap gap-1">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy || !hostUpdateAvailable(host)}
          onClick={() => handlers.onUpdateWorker(host)}
          data-testid="fleet-tab-update"
        >
          <ArrowUpRightIcon className="size-3.5" />
          Update
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => handlers.onRestartWorker(host)}
          data-testid="fleet-tab-restart"
        >
          <RotateCwIcon className="size-3.5" />
          Restart
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy || !host.capabilities.terminal}
          onClick={() => handlers.onOpenLogs(host)}
          data-testid="fleet-tab-logs"
        >
          <ScrollTextIcon className="size-3.5" />
          Logs
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="text-destructive hover:text-destructive"
          disabled={busy}
          onClick={() => handlers.onUninstallWorker(host)}
          data-testid="fleet-tab-uninstall"
        >
          <Trash2Icon className="size-3.5" />
          Uninstall
        </Button>
      </div>

      {host.jobId ? (
        <HostJobProgress job={job.data} loading={job.isPending} error={job.error ?? undefined} />
      ) : null}
    </div>
  );
}

function FleetNodeOnly({ host, handlers }: { host: HostView; handlers: HostCardHandlers }) {
  const node = host.node;
  if (!node) {
    return null;
  }
  const statusKind = nodeStatusKind(node.status);

  return (
    <div className="flex flex-col gap-3" data-testid="fleet-tab-node-only">
      <div className="flex flex-col divide-y divide-border/60 rounded-lg border">
        <FactRow
          label="Status"
          value={
            <span className="flex items-center gap-1.5">
              <StatusDot tone={nodeDotTone(statusKind)} />
              {nodeStatusLabel(statusKind)}
            </span>
          }
        />
        <FactRow label="Role" value={node.role === 'relay' ? 'Relay' : 'Worker'} />
        <FactRow label="Config sync" value={configSyncLabel(node.sync)} />
      </div>

      <p className="text-muted-foreground text-xs leading-relaxed">
        This node was enrolled by invite and has no SSH connection. Attach a connection to manage
        the worker service, read its logs, and uninstall it.
      </p>

      <div className="flex flex-wrap gap-1">
        <Button
          type="button"
          size="sm"
          onClick={() => handlers.onAttachConnection(host)}
          data-testid="fleet-tab-attach-connection"
        >
          Attach SSH connection
        </Button>
        <Button type="button" variant="outline" size="sm" disabled>
          Restart
        </Button>
        <Button type="button" variant="outline" size="sm" disabled>
          Logs
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="text-destructive hover:text-destructive"
          disabled
        >
          Uninstall
        </Button>
      </div>
    </div>
  );
}

function FactRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-3 px-3 py-2 text-xs">
      <span className="text-muted-foreground">{label}</span>
      <span className="min-w-0 break-words">{value}</span>
    </div>
  );
}
