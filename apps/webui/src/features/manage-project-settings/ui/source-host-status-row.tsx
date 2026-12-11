import type { FleetNode, SourceHostStatus } from '@harnesys/contracts';
import { LockIcon } from 'lucide-react';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { formatDayTime } from '@/shared/lib/format-clock';
import { StatusDot, type StatusDotTone } from '@/shared/ui/status-dot';
import { Switch } from '@/shared/ui/switch';
import {
  actionErrorFor,
  detailCopy,
  materializationTone,
  nodeRoleLabel,
} from './source-host-status-matrix.helpers';

export interface HostStatusRowProps {
  row: SourceHostStatus;
  sourceName: string;
  node: FleetNode | undefined;
  hostName?: string;
  hostRole?: string;
  primaryWorktree: string | null;
  isMirrored: boolean;
  prepareEnabled: boolean;
  canRelocate: boolean;
  isOrigin: boolean;
  canAllow: boolean;
  allowed: boolean;
  allowedHint: string;
  allowBusy: boolean;
  onToggleAllowed: (next: boolean) => void;
  onPrepare?: () => void;
  onRelocate?: () => void;
  preparing?: boolean;
  refreshing?: boolean;
  actionError?: string | null;
}

export function HostStatusRow({
  row,
  sourceName,
  node,
  hostName,
  hostRole,
  primaryWorktree,
  isMirrored,
  prepareEnabled,
  canRelocate,
  isOrigin,
  canAllow,
  allowed,
  allowedHint,
  allowBusy,
  onToggleAllowed,
  onPrepare,
  onRelocate,
  preparing,
  actionError,
}: HostStatusRowProps) {
  const timeZone = useOrgTimeZone();
  const name = hostName ?? node?.name ?? 'Unavailable';
  const role = hostRole ?? nodeRoleLabel(node?.role);
  const detail = detailCopy(row, isMirrored);
  const needsPrepare = row.materialization === 'absent' || row.materialization === 'failed';
  const canPrepare =
    prepareEnabled &&
    Boolean(onPrepare) &&
    row.nodeStatus === 'online' &&
    needsPrepare &&
    !preparing;
  return (
    <tr className="border-t" data-testid={`source-host-status-${row.hostId}`}>
      <td className="max-w-40 px-3 py-2">
        <span className="block truncate font-medium">{sourceName}</span>
      </td>
      <td className="min-w-56 max-w-56 px-3 py-2">
        <span className="block break-all font-mono text-xs">{row.path ?? 'Unavailable'}</span>
      </td>
      <td className="px-3 py-2">
        <div className="flex min-w-0 flex-col">
          <span className="truncate font-medium">{name}</span>
          <span className="text-muted-foreground text-xs">{role}</span>
          {row.availabilityReason === 'excluded' ? (
            <span className="text-[10px] text-status-warn">excluded</span>
          ) : null}
          {row.availabilityReason === 'needs-remote' ? (
            <span className="text-[10px] text-muted-foreground">needs remote</span>
          ) : null}
        </div>
      </td>
      <td className="px-3 py-2">
        <StatusCell
          tone={materializationTone(row.materialization)}
          label={row.materialization}
          stale={row.stale || row.refreshRequired}
        />
      </td>
      <td className="px-3 py-2 text-xs">
        {primaryWorktree ? (
          <span className="break-all font-mono">{primaryWorktree}</span>
        ) : (
          <span className="text-muted-foreground">Unavailable</span>
        )}
      </td>
      <td className="px-3 py-2 text-muted-foreground text-xs tabular-nums">
        {row.lastConfirmedAt ? formatDayTime(row.lastConfirmedAt, timeZone) : '—'}
      </td>
      <td className="max-w-56 break-words px-3 py-2 text-xs leading-snug">
        {actionError ?? detail}
      </td>
      <td className="px-3 py-2">
        <AllowedCell
          isOrigin={isOrigin}
          canAllow={canAllow}
          allowed={allowed}
          hint={allowedHint}
          busy={allowBusy}
          onToggle={onToggleAllowed}
        />
      </td>
      <td className="px-3 py-2">
        <RowActions
          canPrepare={Boolean(canPrepare)}
          preparing={Boolean(preparing)}
          canRelocate={canRelocate}
          onPrepare={onPrepare}
          onRelocate={onRelocate}
        />
      </td>
    </tr>
  );
}

function RowActions({
  canPrepare,
  preparing,
  canRelocate,
  onPrepare,
  onRelocate,
}: {
  canPrepare: boolean;
  preparing: boolean;
  canRelocate: boolean;
  onPrepare?: () => void;
  onRelocate?: () => void;
}) {
  if (preparing) {
    return <span className="text-muted-foreground text-xs">Preparing…</span>;
  }
  return (
    <div className="flex flex-wrap gap-1">
      {canPrepare && onPrepare ? (
        <button
          type="button"
          className="rounded border px-2 py-1 text-xs hover:bg-muted"
          data-testid="source-prepare"
          onClick={onPrepare}
        >
          Prepare
        </button>
      ) : null}
      {canRelocate && onRelocate ? (
        <button
          type="button"
          className="rounded border px-2 py-1 text-xs hover:bg-muted"
          data-testid="source-relocate-host"
          onClick={onRelocate}
        >
          Relocate
        </button>
      ) : null}
      {!canPrepare && !canRelocate ? (
        <span className="text-muted-foreground text-xs">—</span>
      ) : null}
    </div>
  );
}

function StatusCell({
  tone,
  label,
  stale,
}: {
  tone: StatusDotTone;
  label: string;
  stale: boolean;
}) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <StatusDot tone={tone} label={label} />
      <span className="capitalize">
        {label}
        {stale ? ' · stale' : ''}
      </span>
    </span>
  );
}

export function availabilityActionError(input: {
  prepare: { isError: boolean; variables?: string; error: unknown };
  refresh: { isError: boolean; variables?: string; error: unknown };
  availability: { isError: boolean; variables?: string[]; error: unknown };
  hostId: string;
}): string | null {
  const base =
    actionErrorFor(input.prepare, input.hostId) ?? actionErrorFor(input.refresh, input.hostId);
  if (base) {
    return base;
  }
  if (input.availability.isError && input.availability.variables?.includes(input.hostId) === true) {
    return input.availability.error instanceof Error
      ? input.availability.error.message
      : 'Action failed';
  }
  return null;
}

function AllowedCell({
  isOrigin,
  canAllow,
  allowed,
  hint,
  busy,
  onToggle,
}: {
  isOrigin: boolean;
  canAllow: boolean;
  allowed: boolean;
  hint: string;
  busy: boolean;
  onToggle: (next: boolean) => void;
}) {
  if (isOrigin) {
    return <Switch checked disabled aria-label="Origin host is always allowed" />;
  }
  if (!canAllow) {
    return <LockIcon className="size-3.5 text-muted-foreground" aria-label={hint} />;
  }
  return (
    <Switch
      checked={allowed}
      disabled={busy}
      aria-label="Allow this host"
      onCheckedChange={onToggle}
    />
  );
}
