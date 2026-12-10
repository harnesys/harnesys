import type { BoardStatus } from '@harnesys/studio-shared';
import { useAgentStore } from '@/entities/agent';
import { useIssueBoardStore } from '@/entities/issue';
import { formatDuration } from '@/entities/session';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import type { IssueRouteEntry, IssueRouteResponse, IssueRouteTotals } from '@/shared/api';
import { formatDateTime } from '@/shared/lib/format-clock';
import { formatUsd } from '@/shared/lib/format-price';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Spinner } from '@/shared/ui/spinner';
import { sortedStatuses } from '../model/board-columns';
import { useIssueRoute } from '../model/use-issue-route';

interface RouteEntryView {
  entry: IssueRouteEntry;
  index: number;
  repeatCount: number;
  isReturn: boolean;
}

const OUTCOME_TEXT: Record<string, string> = {
  completed: 'completed',
  failed: 'failed',
  'budget-exhausted': 'budget exhausted',
  cancelled: 'cancelled',
};

const OUTCOME_CLASS: Record<string, string> = {
  completed: 'bg-status-ok/10 text-status-ok',
  failed: 'bg-destructive/10 text-destructive',
  'budget-exhausted': 'bg-destructive/10 text-destructive',
  cancelled: 'bg-muted text-muted-foreground',
};

export function IssueRouteSection({
  orgId,
  issueId,
  boardId,
}: {
  orgId: string;
  issueId: string;
  boardId: string;
}) {
  const { route, loading, error, reload } = useIssueRoute(orgId, issueId);
  const board = useIssueBoardStore((state) => state.boardById(boardId));
  if (loading && !route) {
    return (
      <div className="flex items-center gap-2 text-muted-foreground text-xs">
        <Spinner className="size-3.5" />
        Loading route…
      </div>
    );
  }
  if (error) {
    return (
      <div className="flex flex-col items-start gap-2">
        <p className="text-muted-foreground text-xs">Failed to load route: {error}</p>
        <Button variant="outline" size="sm" onClick={reload}>
          Retry
        </Button>
      </div>
    );
  }
  if (!route) {
    return <p className="text-muted-foreground text-xs">Route data is not available.</p>;
  }
  const statuses = board ? sortedStatuses(board.statuses) : [];
  return <RouteBody route={route} statuses={statuses} />;
}

function RouteBody({ route, statuses }: { route: IssueRouteResponse; statuses: BoardStatus[] }) {
  const views = buildRouteEntryViews(route.entries, statuses);
  return (
    <div className="flex flex-col gap-2">
      {views.length === 0 ? (
        <p className="text-muted-foreground text-xs">
          No runs yet — this card has not executed any runs.
        </p>
      ) : (
        <ol className="flex flex-col" data-testid="board-diagram-issue-route">
          {views.map((view) => (
            <RouteEntryRow key={view.index} view={view} statuses={statuses} />
          ))}
        </ol>
      )}
      <RouteTotalsLine totals={route.totals} />
      <p className="text-[10px] text-muted-foreground">
        Executed runs only — statuses the card entered without a run are not shown.
      </p>
    </div>
  );
}

function RouteEntryRow({ view, statuses }: { view: RouteEntryView; statuses: BoardStatus[] }) {
  const timeZone = useOrgTimeZone();
  const agentName = useAgentStore((state) =>
    view.entry.agentId
      ? state.items.find((agent) => agent.id === view.entry.agentId)?.name
      : undefined,
  );
  const { entry } = view;
  const statusLabel =
    statuses.find((status) => status.key === entry.statusKey)?.label ?? entry.statusKey;
  const cost = entry.costUsd === null ? null : formatUsd(entry.costUsd);
  return (
    <li className="relative flex flex-col gap-1 border-border/60 border-l py-1.5 pl-4">
      <span
        aria-hidden="true"
        className="absolute top-3 -left-[3.5px] size-[6px] rounded-full bg-muted-foreground/40"
      />
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-medium text-foreground text-xs">{statusLabel}</span>
        {view.repeatCount > 1 ? (
          <Badge
            variant="outline"
            className="rounded-md border-none bg-muted px-1.5 py-0 font-mono text-[10px] text-muted-foreground"
            title={`Status visited ${view.repeatCount} times`}
          >
            ×{view.repeatCount}
          </Badge>
        ) : null}
        {view.isReturn ? (
          <span className="rounded-sm border border-amber-500/50 px-1.5 py-px font-medium text-[9px] text-amber-600 uppercase">
            return
          </span>
        ) : null}
        {entry.outcome ? (
          <Badge
            variant="outline"
            className={`rounded-md border-none px-1.5 py-0 font-mono text-[10px] ${OUTCOME_CLASS[entry.outcome] ?? 'bg-muted text-muted-foreground'}`}
            data-testid={`issue-route-outcome-${entry.outcome}`}
          >
            {OUTCOME_TEXT[entry.outcome] ?? entry.outcome}
          </Badge>
        ) : null}
        {cost ? (
          <span className="ml-auto shrink-0 font-mono text-foreground text-xs">{cost}</span>
        ) : null}
      </div>
      <p className="text-[11px] text-muted-foreground">
        {formatDateTime(entry.enteredAt, timeZone)}
        {' → '}
        {entry.settledAt ? formatDateTime(entry.settledAt, timeZone) : 'in progress'}
        {entry.settledAt ? ` · ${formatSpan(entry.enteredAt, entry.settledAt)}` : ''}
        {agentName ? ` · ${agentName}` : ''}
      </p>
      {entry.stopReason ? (
        <p className="text-[11px] text-muted-foreground">Stop reason: {entry.stopReason}</p>
      ) : null}
    </li>
  );
}

function RouteTotalsLine({ totals }: { totals: IssueRouteTotals }) {
  return (
    <p className="text-muted-foreground text-xs">
      {totals.runs} {totals.runs === 1 ? 'run' : 'runs'}
      {totals.costUsd !== null ? ` · ${formatUsd(totals.costUsd)} total` : ''}
    </p>
  );
}

function buildRouteEntryViews(
  entries: IssueRouteEntry[],
  statuses: BoardStatus[],
): RouteEntryView[] {
  const rank = new Map(
    sortedStatuses(statuses).map((status, index) => [status.key, index] as const),
  );
  const occurrences = new Map<string, number>();
  for (const entry of entries) {
    occurrences.set(entry.statusKey, (occurrences.get(entry.statusKey) ?? 0) + 1);
  }
  return entries.map((entry, index) => {
    const previous = index > 0 ? entries[index - 1] : null;
    const from = previous ? rank.get(previous.statusKey) : undefined;
    const to = rank.get(entry.statusKey);
    return {
      entry,
      index,
      repeatCount: occurrences.get(entry.statusKey) ?? 1,
      isReturn: from !== undefined && to !== undefined && to <= from,
    };
  });
}

function formatSpan(enteredAt: string, settledAt: string): string {
  const ms = Date.parse(settledAt) - Date.parse(enteredAt);
  if (!Number.isFinite(ms) || ms <= 0) {
    return '<1ms';
  }
  if (ms < 60_000) {
    return formatDuration(ms);
  }
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) {
    return formatDuration(ms);
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours}h ${minutes % 60}m`;
  }
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}
