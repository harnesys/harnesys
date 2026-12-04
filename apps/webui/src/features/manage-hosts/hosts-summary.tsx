import type { HostView } from '@harnesys/contracts';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { formatClock } from '@/shared/lib/format-clock';
import { StatusDot } from '@/shared/ui/status-dot';
import { summarizeHosts } from './host-status';

interface HostsSummaryProps {
  live: boolean;
  lastUpdated: number | null;
  relayUrl: string | null;
  orgId: string;
  hosts: HostView[];
  loading: boolean;
}

export function HostsSummary({
  live,
  lastUpdated,
  relayUrl,
  orgId,
  hosts,
  loading,
}: HostsSummaryProps) {
  const timeZone = useOrgTimeZone();
  const summary = summarizeHosts(hosts);
  return (
    <div
      className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border bg-card px-4 py-3 text-xs"
      data-testid="hosts-summary"
    >
      <span className="flex items-center gap-2 font-medium text-sm">
        <StatusDot tone={live ? 'live' : 'off'} label={live ? 'Live' : 'Paused'} />
        <span data-testid="hosts-live-pulse">{live ? 'Fleet live' : 'Fleet paused'}</span>
      </span>
      {relayUrl ? (
        <span className="min-w-0 truncate font-mono text-muted-foreground">
          relay {relayUrl}
          <span className="text-muted-foreground/60"> · org {orgId.slice(0, 8)}</span>
        </span>
      ) : null}
      <span className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
        {loading ? (
          <span className="text-muted-foreground">Loading hosts...</span>
        ) : (
          <span className="flex items-center gap-4" data-testid="hosts-presence-summary">
            <span className="inline-flex items-center gap-1.5">
              <StatusDot tone="ok" />
              <span className="font-medium text-foreground">{summary.online}</span>
              <span className="text-muted-foreground">online</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <StatusDot tone="off" />
              <span className="font-medium text-foreground">{summary.offline}</span>
              <span className="text-muted-foreground">offline</span>
            </span>
          </span>
        )}
        {lastUpdated ? (
          <span className="font-mono text-muted-foreground">
            last sync {formatClock(lastUpdated, timeZone)}
          </span>
        ) : null}
      </span>
    </div>
  );
}
