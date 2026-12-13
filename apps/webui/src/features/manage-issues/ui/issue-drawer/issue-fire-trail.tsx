import type {
  BoardRule,
  IssueFireOutcome,
  IssueFireTrailEntry,
  IssueNudgeOutcome,
} from '@harnesys/contracts';
import type { BoardStatus } from '@harnesys/studio-shared';
import { RotateCcwIcon, TimerIcon } from 'lucide-react';
import type { Agent } from '@/entities/agent';
import { useIssueStore } from '@/entities/issue';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { nudgeIssueRecord } from '@/shared/api';
import { formatFullDate } from '@/shared/lib/format-clock';
import { cn } from '@/shared/lib/utils';
import { toast } from '@/shared/ui/toast';
import { statusOf } from '../../model/board-columns';

export function IssueFireTrail({
  orgId,
  issueId,
  fireTrail,
  agents,
  statuses,
  rules,
}: {
  orgId: string;
  issueId: string;
  fireTrail: IssueFireTrailEntry[];
  agents: Agent[];
  statuses: BoardStatus[];
  rules: BoardRule[];
}) {
  const timeZone = useOrgTimeZone();
  return (
    <ul className="space-y-2">
      {[...fireTrail].reverse().map((entry, index) => {
        const agent = agents.find((item) => item.id === entry.agentId);
        const failed = entry.outcome === 'failed';
        const queued = entry.outcome === 'queued';
        return (
          <li key={`${entry.at}-${entry.agentId}-${index}`} className="flex flex-col gap-1">
            <span className="flex items-center gap-1.5">
              <span className="font-medium text-foreground">{agent?.name ?? 'agent'}</span>
              <span className="rounded bg-muted px-1 font-mono text-[10px] uppercase">
                {entry.reason}
              </span>
              {entry.outcome && entry.outcome !== 'fired' ? (
                <span
                  className={cn(
                    'inline-flex items-center gap-1 rounded px-1 font-mono text-[10px] uppercase',
                    outcomeBadgeClass(entry.outcome),
                  )}
                >
                  {queued ? <TimerIcon className="size-3" /> : null}
                  {entry.outcome}
                </span>
              ) : null}
            </span>
            <span className="text-[10px] text-muted-foreground/70">
              {statusOf(statuses, entry.statusKey)?.label ?? entry.statusKey}
              {entry.ruleId
                ? ` · via ${rules.find((rule) => rule.id === entry.ruleId)?.name ?? entry.ruleId.slice(0, 8)}`
                : null}{' '}
              · {formatFullDate(entry.at, timeZone)}
            </span>
            {entry.retryAt ? (
              <span className="text-[10px] text-muted-foreground/70">
                retry {formatFullDate(entry.retryAt, timeZone)}
              </span>
            ) : null}
            {entry.error ? (
              <span
                className={cn(
                  'break-words font-mono text-[10px]',
                  queued ? 'text-status-warn' : 'text-destructive',
                )}
                title={entry.error}
              >
                {entry.error}
              </span>
            ) : null}
            {failed && index === 0 ? <FireRetryButton orgId={orgId} issueId={issueId} /> : null}
          </li>
        );
      })}
    </ul>
  );
}

function outcomeBadgeClass(outcome: IssueFireOutcome): string {
  if (outcome === 'failed') {
    return 'bg-destructive/15 text-destructive';
  }
  if (outcome === 'suppressed') {
    return 'bg-muted text-muted-foreground';
  }
  return 'bg-status-warn/15 text-status-warn';
}

function FireRetryButton({ orgId, issueId }: { orgId: string; issueId: string }) {
  return (
    <button
      type="button"
      className="inline-flex w-fit items-center gap-1 rounded-md border border-destructive/35 px-2 py-0.5 text-[11px] text-destructive transition-colors hover:bg-destructive/10"
      onClick={() => {
        void runNudge(orgId, issueId);
      }}
    >
      <RotateCcwIcon className="size-3" />
      Re-run
    </button>
  );
}

async function runNudge(orgId: string, issueId: string): Promise<void> {
  try {
    const result = await nudgeIssueRecord(orgId, issueId);
    useIssueStore.getState().upsert(result.issue);
    toast.add({
      title: nudgeTitle(result.outcome),
      ...(result.message ? { description: result.message } : {}),
      type: result.outcome === 'failed' ? 'error' : 'info',
    });
  } catch (error) {
    toast.add({
      title: 'Nudge failed',
      description: error instanceof Error ? error.message : 'Retry failed',
      type: 'error',
    });
  }
}

function nudgeTitle(outcome: IssueNudgeOutcome): string {
  if (outcome === 'fired') {
    return 'Agent re-run started';
  }
  if (outcome === 'failed') {
    return 'Nudge failed';
  }
  return 'Nudge deferred';
}
