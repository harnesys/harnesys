import type { HostView } from '@harnesys/contracts';
import { PencilIcon, RefreshCwIcon } from 'lucide-react';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { formatDayTime } from '@/shared/lib/format-clock';
import { Button } from '@/shared/ui/button';
import { StatusDot } from '@/shared/ui/status-dot';
import type { HostCardHandlers } from './host-card-handlers';
import {
  configSyncLabel,
  connectionStatusLabel,
  connectionStatusTone,
  fleetLine,
  formatDisk,
  nodeDotTone,
  nodeStatusKind,
  nodeStatusLabel,
} from './host-status';

interface HostSheetOverviewProps {
  host: HostView;
  busy: boolean;
  localNodeId: string | null;
  handlers: HostCardHandlers;
}

export function HostSheetOverview({ host, busy, localNodeId, handlers }: HostSheetOverviewProps) {
  const connection = host.connection;
  const node = host.node;
  return (
    <div className="flex flex-col gap-4">
      {connection ? (
        <div className="flex flex-wrap gap-1">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => handlers.onCheck(host)}
            data-testid="host-sheet-check"
          >
            <RefreshCwIcon className="size-3.5" />
            Check
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => handlers.onEdit(host)}
            data-testid="host-sheet-edit"
          >
            <PencilIcon className="size-3.5" />
            Edit
          </Button>
        </div>
      ) : null}

      <div className="flex flex-col divide-y divide-border/60 rounded-lg border">
        {connection ? <ConnectionFacts host={host} /> : null}
        {!connection && node ? <NodeFacts host={host} /> : null}
      </div>

      {connection ? <HostFingerprints host={host} /> : null}

      {!connection && node ? (
        <HostFleetActions
          host={host}
          busy={busy}
          isSelf={localNodeId !== null && node.id === localNodeId}
          handlers={handlers}
        />
      ) : null}
    </div>
  );
}

function ConnectionFacts({ host }: { host: HostView }) {
  const timeZone = useOrgTimeZone();
  const connection = host.connection;
  if (!connection) {
    return null;
  }
  return (
    <>
      <FactRow
        label="Address"
        value={`${connection.summary.username}@${connection.summary.host}:${connection.summary.port}`}
        mono
      />
      <FactRow label="Authentication" value={connection.summary.authMethod} />
      <FactRow
        label="Status"
        value={
          <span className="flex items-center gap-1.5">
            <StatusDot tone={connectionStatusTone(connection.status.state)} />
            {connectionStatusLabel(connection.status.state)}
          </span>
        }
      />
      {connection.status.message ? (
        <FactRow
          label="Last error"
          value={<span className="text-destructive">{connection.status.message}</span>}
        />
      ) : null}
      {connection.status.checkedAt ? (
        <FactRow label="Last check" value={formatDayTime(connection.status.checkedAt, timeZone)} />
      ) : null}
      {connection.facts ? (
        <>
          <FactRow
            label="System"
            value={`${connection.facts.distro ?? connection.facts.os} / ${connection.facts.arch}`}
          />
          <FactRow label="Shell" value={connection.facts.shell} mono />
          <FactRow label="Home" value={connection.facts.home} mono />
        </>
      ) : null}
      <FactRow
        label="Fleet"
        value={<span className="text-muted-foreground">{fleetLine(host)}</span>}
      />
    </>
  );
}

function NodeFacts({ host }: { host: HostView }) {
  const timeZone = useOrgTimeZone();
  const node = host.node;
  if (!node) {
    return null;
  }
  const disk = formatDisk(node.diskFreeBytes);
  return (
    <>
      <FactRow
        label="Node"
        value={
          <span className="flex items-center gap-1.5">
            <StatusDot tone={nodeDotTone(nodeStatusKind(node.status))} />
            {nodeStatusLabel(nodeStatusKind(node.status))}
          </span>
        }
      />
      <FactRow label="Config sync" value={configSyncLabel(node.sync)} />
      <FactRow
        label="Last seen"
        value={node.lastSeenAt ? formatDayTime(node.lastSeenAt, timeZone) : 'never'}
      />
      <FactRow label="Active runs" value={String(node.activeRuns)} />
      {disk ? <FactRow label="Disk" value={disk} /> : null}
    </>
  );
}

function HostFingerprints({ host }: { host: HostView }) {
  const connection = host.connection;
  if (!connection) {
    return null;
  }
  return (
    <div className="flex flex-col gap-2" data-testid="host-sheet-fingerprints">
      <p className="font-medium text-sm">Trusted host keys</p>
      <p className="text-muted-foreground text-xs">
        {connection.status.code === 'HOST_KEY_CHANGED'
          ? 'The host key changed. Open Edit to compare and trust the new key.'
          : 'The relay checks these fingerprints on every connection.'}
      </p>
      <ul className="flex flex-col divide-y divide-border/60 rounded-lg border">
        {connection.hostKeys.map((key) => (
          <li key={key.fingerprint} className="flex flex-col gap-0.5 px-3 py-2">
            <span className="font-mono text-[11px] text-muted-foreground">{key.algorithm}</span>
            <span className="select-all break-all font-mono text-xs">{key.fingerprint}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function HostFleetActions({
  host,
  busy,
  isSelf,
  handlers,
}: {
  host: HostView;
  busy: boolean;
  isSelf: boolean;
  handlers: HostCardHandlers;
}) {
  const node = host.node;
  if (!node) {
    return null;
  }
  if (isSelf && node.role === 'worker') {
    return (
      <div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="text-destructive hover:text-destructive"
          disabled={busy}
          onClick={() => handlers.onLeave(host)}
          data-testid="host-sheet-leave"
        >
          Leave organization
        </Button>
      </div>
    );
  }
  if (isSelf) {
    return null;
  }
  return (
    <div className="flex flex-wrap gap-1">
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={busy}
        onClick={() => handlers.onDisconnect(host)}
        data-testid="host-sheet-disconnect"
      >
        Disconnect
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={busy}
        onClick={() => handlers.onRotate(host)}
        data-testid="host-sheet-rotate"
      >
        Rotate token
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="text-destructive hover:text-destructive"
        disabled={busy}
        onClick={() => handlers.onRemove(host)}
        data-testid="host-sheet-remove"
      >
        Remove
      </Button>
    </div>
  );
}

function FactRow({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: React.ReactNode;
  mono?: boolean;
}) {
  return (
    <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-3 px-3 py-2 text-xs">
      <span className="text-muted-foreground">{label}</span>
      <span className={`min-w-0 break-words ${mono ? 'font-mono' : ''}`}>{value}</span>
    </div>
  );
}
