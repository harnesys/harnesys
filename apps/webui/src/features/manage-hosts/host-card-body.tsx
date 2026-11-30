import type { HostView } from '@harnesys/contracts';
import { ServerIcon } from 'lucide-react';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { formatDayTime } from '@/shared/lib/format-clock';
import { RowChip } from '@/shared/ui/capability-rows';
import { StatusDot } from '@/shared/ui/status-dot';
import {
  configSyncLabel,
  connectionStatusLabel,
  connectionStatusTone,
  fleetLine,
  fleetTone,
  formatDisk,
  hostUpdateAvailable,
  nodeDotTone,
  nodeStatusKind,
} from './host-status';

interface HostCardBodyProps {
  host: HostView;
  onOpen: (host: HostView) => void;
}

function HostBadges({ host }: { host: HostView }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {host.connection ? <RowChip>ssh</RowChip> : null}
      {host.node || host.fleet !== 'none' ? (
        <RowChip tone={host.fleet === 'linked' ? 'ok' : 'neutral'}>Fleet node</RowChip>
      ) : null}
      {host.tunnel ? <RowChip tone="info">Tunnel</RowChip> : null}
      {hostUpdateAvailable(host) ? <RowChip tone="danger">Update available</RowChip> : null}
    </div>
  );
}

export function HostCardBody({ host, onOpen }: HostCardBodyProps) {
  const timeZone = useOrgTimeZone();
  const connection = host.connection;
  const node = host.node;
  const status = connection?.status;
  const nodeKind = node ? nodeStatusKind(node.status) : null;
  const lastCheck = status?.checkedAt ? formatDayTime(status.checkedAt, timeZone) : null;
  const disk = formatDisk(node?.diskFreeBytes);
  const fleetToneValue = fleetTone(host);
  const dotTone = fleetToneValue === 'neutral' ? 'off' : fleetToneValue;

  return (
    <button
      type="button"
      className="flex min-w-0 flex-col gap-3 p-4 text-left"
      onClick={() => onOpen(host)}
    >
      <div className="flex min-w-0 items-start gap-2">
        <ServerIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate font-medium text-sm">{host.name}</span>
            {connection ? (
              <StatusDot
                tone={connectionStatusTone(status?.state ?? 'idle')}
                label={connectionStatusLabel(status?.state ?? 'idle')}
              />
            ) : null}
            {node && nodeKind ? (
              <StatusDot tone={nodeDotTone(nodeKind)} label={`Fleet node ${node.status}`} />
            ) : null}
          </div>
          <HostBadges host={host} />
        </div>
      </div>

      {connection ? (
        <div className="flex min-w-0 flex-wrap gap-x-3 gap-y-1 font-mono text-muted-foreground text-xs">
          <span className="truncate">
            {connection.summary.username}@{connection.summary.host}:{connection.summary.port}
          </span>
        </div>
      ) : null}

      <dl className="grid gap-1 text-muted-foreground text-xs">
        {connection?.facts ? (
          <div className="flex gap-2">
            <dt className="sr-only">System</dt>
            <dd>
              {connection.facts.distro ?? connection.facts.os} / {connection.facts.arch}
            </dd>
          </div>
        ) : null}
        <div className="flex gap-2">
          <dt>Sources</dt>
          <dd className="tabular-nums">{host.sourceCount}</dd>
        </div>
        {lastCheck ? (
          <div className="flex gap-2">
            <dt>Last check</dt>
            <dd className="tabular-nums">{lastCheck}</dd>
          </div>
        ) : null}
        {node ? (
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            <dd>{configSyncLabel(node.sync)}</dd>
            {disk ? <dd>{disk}</dd> : null}
            <dd>Seen {node.lastSeenAt ? formatDayTime(node.lastSeenAt, timeZone) : 'never'}</dd>
          </div>
        ) : null}
      </dl>

      <div className="flex items-center gap-1.5 text-xs">
        <StatusDot tone={dotTone} />
        <span
          className={fleetToneValue === 'danger' ? 'text-destructive' : 'text-muted-foreground'}
          data-testid={`host-fleet-line-${host.id}`}
        >
          {fleetLine(host)}
        </span>
      </div>
    </button>
  );
}
