import type { HostView } from '@harnesys/contracts';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { formatClock } from '@/shared/lib/format-clock';
import { RowChip } from '@/shared/ui/capability-rows';
import { SettingsSection } from '@/shared/ui/settings-kit';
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
    <SettingsSection
      label="Fleet"
      description={
        relayUrl ? (
          <span className="font-mono">
            relay {relayUrl}
            <span className="text-muted-foreground/60"> · org {orgId.slice(0, 8)}</span>
          </span>
        ) : undefined
      }
      testId="hosts-summary"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-1 py-2">
        <span className="flex items-center gap-2 text-sm">
          <StatusDot tone={live ? 'live' : 'off'} label={live ? 'Live' : 'Paused'} />
          <span data-testid="hosts-live-pulse" className="text-foreground">
            {live ? 'Live' : 'Paused'}
          </span>
          {lastUpdated ? (
            <span className="text-muted-foreground text-xs tabular-nums">
              {formatClock(lastUpdated, timeZone)}
            </span>
          ) : null}
        </span>
        {loading ? (
          <span className="text-muted-foreground text-xs">Loading hosts...</span>
        ) : (
          <span
            className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums"
            data-testid="hosts-presence-summary"
          >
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
        {hosts.length > 0 ? <RowChip testId="hosts-total">{hosts.length} hosts</RowChip> : null}
      </div>
    </SettingsSection>
  );
}
