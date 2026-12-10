import type {
  GetIssueResponse,
  IssueCap,
  IssueLastRun,
  RunSettledOutcome,
} from '@harnesys/contracts';
import type { ReactNode } from 'react';
import { useAgentStore } from '@/entities/agent';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { formatDateTime } from '@/shared/lib/format-clock';
import { Button } from '@/shared/ui/button';
import { SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import { Spinner } from '@/shared/ui/spinner';
import { useIssueDetail } from '../model/use-issue-detail';
import { IssueRouteSection } from './board-diagram-issue-route';
import { IssueReasonBadge } from './board-diagram-reason-badge';

const OUTCOME_TEXT: Record<RunSettledOutcome, string> = {
  completed: 'completed',
  failed: 'failed',
  'budget-exhausted': 'budget exhausted',
  cancelled: 'cancelled',
};

export function BoardDiagramIssueDetail({ orgId, issueId }: { orgId: string; issueId: string }) {
  const { detail, loading, error, reload } = useIssueDetail(orgId, issueId);
  if (loading && !detail) {
    return (
      <div className="flex flex-1 items-center justify-center gap-2 text-muted-foreground text-sm">
        <Spinner className="size-4" />
        Loading issue…
      </div>
    );
  }
  if (error) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 text-muted-foreground">
        <p className="text-sm">Failed to load issue details: {error}</p>
        <Button variant="outline" size="sm" onClick={reload}>
          Retry
        </Button>
      </div>
    );
  }
  if (!detail) {
    return (
      <div className="flex flex-1 items-center justify-center text-muted-foreground text-sm">
        Issue data is not available.
      </div>
    );
  }
  return <IssueDetailBody detail={detail} orgId={orgId} />;
}

function IssueDetailBody({ detail, orgId }: { detail: GetIssueResponse; orgId: string }) {
  const issue = detail.issue;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-4">
      <SheetHeader className="p-0">
        <SheetTitle className="wrap-break-word">{issue.title}</SheetTitle>
        <SheetDescription>Why this card stands and what happens next.</SheetDescription>
      </SheetHeader>
      <DetailSection title="Reason">
        {issue.reason ? (
          <div className="flex flex-col gap-1">
            <IssueReasonBadge reason={issue.reason} />
            {issue.reason.detail ? (
              <p className="text-muted-foreground text-xs">{issue.reason.detail}</p>
            ) : null}
          </div>
        ) : (
          <EmptyHint text="No reason recorded for this card." />
        )}
      </DetailSection>
      <DetailSection title="Next">
        <NextBody detail={detail} />
      </DetailSection>
      <DetailSection title="Attempts">
        <AttemptsBody detail={detail} />
      </DetailSection>
      <DetailSection title="Last run">
        <LastRunBody detail={detail} />
      </DetailSection>
      <DetailSection title="Route">
        <IssueRouteSection orgId={orgId} issueId={detail.issue.id} boardId={detail.issue.boardId} />
      </DetailSection>
      <DetailSection title="Watchdog">
        <WatchdogBody detail={detail} />
      </DetailSection>
    </div>
  );
}

function NextBody({ detail }: { detail: GetIssueResponse }) {
  const next = detail.issue.next;
  if (!next) {
    return <EmptyHint text="No next-step projection available." />;
  }
  return (
    <div className="flex flex-col gap-2">
      {next.reason ? <IssueReasonBadge reason={next.reason} /> : null}
      <NextList
        title="On run settle"
        empty="No run_settled rules will fire when the run settles."
        items={(next.onSettle ?? []).map((rule) => (
          <li key={rule.ruleId}>
            <span className="font-medium text-foreground">{rule.name ?? rule.ruleId}</span>
            {` — outcomes ${rule.outcomes.join(', ')}, assigns ${rule.assignee?.displayName ?? 'nobody'}`}
          </li>
        ))}
      />
      <NextList
        title="On status entry"
        empty="No rules will fire on entering the next status."
        items={(next.onStatusEntry ?? []).map((rule) => (
          <li key={rule.ruleId}>
            <span className="font-medium text-foreground">{rule.name ?? rule.ruleId}</span>
            {next.onStatusEntryStatusKey ? (
              <>
                {' — on entering '}
                <span className="font-mono">{next.onStatusEntryStatusKey}</span>
              </>
            ) : null}
          </li>
        ))}
      />
      <NextCap next={next.cap ?? null} />
    </div>
  );
}

function NextCap({ next }: { next: IssueCap | null | undefined }) {
  if (!next) {
    return <EmptyHint text="No run cap configured." />;
  }
  return (
    <p>
      Run cap: {next.attempts} of {next.maxRunsPerStatus} runs used
      {next.reached ? (
        <span className="text-status-warn"> — cap reached, automatic starts are blocked</span>
      ) : null}
    </p>
  );
}

function NextList({ title, empty, items }: { title: string; empty: string; items: ReactNode[] }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-[10px] text-muted-foreground uppercase tracking-wider">{title}</p>
      {items.length === 0 ? (
        <p className="text-muted-foreground text-xs">{empty}</p>
      ) : (
        <ul className="flex flex-col gap-1 text-xs">{items}</ul>
      )}
    </div>
  );
}

function AttemptsBody({ detail }: { detail: GetIssueResponse }) {
  const byStatus = detail.issue.attemptsByStatus;
  const byAssignee = detail.issue.attemptsByAssignee;
  const statusEntries = Object.entries(byStatus ?? {});
  const assigneeEntries = Object.entries(byAssignee ?? {});
  if (statusEntries.length === 0 && assigneeEntries.length === 0) {
    return <EmptyHint text="No terminal runs recorded yet." />;
  }
  return (
    <div className="flex flex-col gap-2">
      {statusEntries.length > 0 ? <KeyValueList title="By status" entries={statusEntries} /> : null}
      {assigneeEntries.length > 0 ? (
        <KeyValueList title="By assignee" entries={assigneeEntries} />
      ) : null}
    </div>
  );
}

function KeyValueList({ title, entries }: { title: string; entries: [string, number][] }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-[10px] text-muted-foreground uppercase tracking-wider">{title}</p>
      <ul className="flex flex-col gap-0.5 text-xs">
        {entries.map(([key, count]) => (
          <li key={key} className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate font-mono">{key}</span>
            <span className="shrink-0 text-muted-foreground">{count}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function LastRunBody({ detail }: { detail: GetIssueResponse }) {
  const timeZone = useOrgTimeZone();
  const lastRun: IssueLastRun | null = detail.issue.lastRun ?? null;
  const agentName = useAgentStore((state) =>
    lastRun ? state.items.find((agent) => agent.id === lastRun.agentId)?.name : undefined,
  );
  if (!lastRun) {
    return <EmptyHint text="No runs recorded for this card yet." />;
  }
  return (
    <ul className="flex flex-col gap-1 text-xs">
      <DetailRow label="Agent">{agentName ?? lastRun.agentId}</DetailRow>
      <DetailRow label="Requested status">
        <span className="font-mono">{lastRun.requestedStatus}</span>
      </DetailRow>
      <DetailRow label="Outcome">
        {lastRun.outcome ? OUTCOME_TEXT[lastRun.outcome] : 'not settled'}
      </DetailRow>
      {lastRun.stopReason ? <DetailRow label="Stop reason">{lastRun.stopReason}</DetailRow> : null}
      <DetailRow label="Settled">
        {lastRun.settledAt ? formatDateTime(lastRun.settledAt, timeZone) : '—'}
      </DetailRow>
    </ul>
  );
}

function WatchdogBody({ detail }: { detail: GetIssueResponse }) {
  const timeZone = useOrgTimeZone();
  const escalation = detail.escalation;
  const watchdog = detail.issue.next?.watchdog;
  if (!escalation && !watchdog?.policyId) {
    return <EmptyHint text="No watchdog policy applies to this card." />;
  }
  return (
    <ul className="flex flex-col gap-1 text-xs">
      {escalation ? (
        <>
          <DetailRow label="Policy">{escalation.policyName}</DetailRow>
          <DetailRow label="Scope">{escalation.scope}</DetailRow>
          <DetailRow label="In status since">
            {formatDateTime(escalation.inStatusSince, timeZone)}
          </DetailRow>
          {escalation.nextStepAt ? (
            <DetailRow label="Next step">
              {formatDateTime(escalation.nextStepAt, timeZone)}
              {escalation.nextActionKind ? ` — ${escalation.nextActionKind}` : ''}
            </DetailRow>
          ) : (
            <DetailRow label="Next step">no further steps scheduled</DetailRow>
          )}
        </>
      ) : (
        <>
          <DetailRow label="Event">{watchdog?.nextActionKind ?? '—'}</DetailRow>
          <DetailRow label="Next step">
            {watchdog?.nextStepAt ? formatDateTime(watchdog.nextStepAt, timeZone) : '—'}
          </DetailRow>
        </>
      )}
    </ul>
  );
}

function DetailSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5" data-testid={`board-diagram-detail-${title}`}>
      <h3 className="font-medium text-foreground text-xs uppercase tracking-wider">{title}</h3>
      {children}
    </section>
  );
}

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <li className="flex items-start justify-between gap-2">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className="min-w-0 text-right text-foreground">{children}</span>
    </li>
  );
}

function EmptyHint({ text }: { text: string }) {
  return <p className="text-muted-foreground text-xs">{text}</p>;
}
