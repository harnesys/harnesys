import type {
  ActorPublic,
  BoardRule as BoardRuleRecord,
  GetIssueResponse,
  IssueCap,
  IssueLastRun,
  RunSettledOutcome,
} from '@harnesys/contracts';
import type { BoardStatus, IssueLabelRecord } from '@harnesys/studio-shared';
import type { ReactNode } from 'react';
import type { Agent } from '@/entities/agent';
import { useAgentStore } from '@/entities/agent';
import type { Department } from '@/entities/department';
import { useIssueBoardStore, useIssueLabelStore } from '@/entities/issue';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { formatDateTime } from '@/shared/lib/format-clock';
import { Button } from '@/shared/ui/button';
import { SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import { Spinner } from '@/shared/ui/spinner';
import { sortedStatuses, statusOf } from '../model/board-columns';
import { ruleSummary } from '../model/rule-summary';
import { useIssueDetail } from '../model/use-issue-detail';
import { IssueRouteSection } from './board-diagram-issue-route';
import { IssueReasonBadge } from './board-diagram-reason-badge';
import { IssueScriptRuns } from './issue-drawer/issue-script-runs';
import { IssueWorkflowRuns } from './issue-drawer/issue-workflow-runs';

const OUTCOME_TEXT: Record<RunSettledOutcome, string> = {
  completed: 'completed',
  failed: 'failed',
  'budget-exhausted': 'budget exhausted',
  cancelled: 'cancelled',
};

const PRIORITY_TEXT: Record<number, string> = { 1: 'P1', 2: 'P2', 3: 'P3', 4: 'P4' };

export interface IssueDetailContext {
  agents: Agent[];
  actors: readonly ActorPublic[];
  departments: readonly Department[];
}

export function BoardDiagramIssueDetail({
  orgId,
  issueId,
  agents,
  actors,
  departments,
}: IssueDetailContext & { orgId: string; issueId: string }) {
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
  return (
    <IssueDetailBody
      detail={detail}
      orgId={orgId}
      agents={agents}
      actors={actors}
      departments={departments}
      onChanged={reload}
    />
  );
}

function IssueDetailBody({
  detail,
  orgId,
  agents,
  actors,
  departments,
  onChanged,
}: IssueDetailContext & {
  detail: GetIssueResponse;
  orgId: string;
  onChanged: () => void;
}) {
  const issue = detail.issue;
  const board = useIssueBoardStore((state) => state.boardById(issue.boardId));
  const labels = useIssueLabelStore((state) => state.items);
  const statuses = board ? sortedStatuses(board.statuses) : [];
  const rules = board?.rules ?? [];
  const status = statusOf(statuses, issue.statusKey);
  const context: IssueDetailContext = { agents, actors, departments };
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 pt-4 pb-6">
      <SheetHeader className="gap-1 p-0 pr-8">
        <SheetTitle className="wrap-break-word leading-snug">{issue.title}</SheetTitle>
        <SheetDescription>Why this card stands and what happens next.</SheetDescription>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-muted-foreground text-xs">
          {status ? (
            <span className="flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="size-2 rounded-full"
                style={{ backgroundColor: status.color ?? '#94a3b8' }}
              />
              {status.label}
            </span>
          ) : (
            <span className="font-mono">{issue.statusKey}</span>
          )}
          <span>{issue.assignee?.displayName ?? 'Unassigned'}</span>
          <span>{PRIORITY_TEXT[issue.priority] ?? `P${issue.priority}`}</span>
        </div>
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
        <NextBody
          detail={detail}
          rules={rules}
          statuses={statuses}
          labels={labels}
          context={context}
        />
      </DetailSection>
      <DetailSection title="Attempts">
        <AttemptsBody detail={detail} statuses={statuses} context={context} />
      </DetailSection>
      <DetailSection title="Last run">
        <LastRunBody detail={detail} statuses={statuses} />
      </DetailSection>
      <DetailSection title="Script steps">
        {detail.scriptRuns && detail.scriptRuns.length > 0 ? (
          <IssueScriptRuns runs={detail.scriptRuns} rules={rules} />
        ) : (
          <EmptyHint text="No script steps have run on this card." />
        )}
      </DetailSection>
      <DetailSection title="Workflows">
        <IssueWorkflowRuns
          orgId={orgId}
          issue={detail.issue}
          runs={detail.workflowRuns ?? []}
          onChanged={onChanged}
        />
      </DetailSection>
      <DetailSection title="Route">
        <IssueRouteSection orgId={orgId} issueId={issue.id} boardId={issue.boardId} />
      </DetailSection>
      <DetailSection title="Watchdog">
        <WatchdogBody detail={detail} />
      </DetailSection>
    </div>
  );
}

function ruleLabel(
  ruleId: string,
  rules: BoardRuleRecord[],
  statuses: BoardStatus[],
  labels: IssueLabelRecord[],
  context: IssueDetailContext,
): ReactNode {
  const rule = rules.find((item) => item.id === ruleId);
  if (!rule) {
    return <span className="font-medium text-foreground">Rule no longer on this board</span>;
  }
  if (rule.name !== undefined && rule.name.trim() !== '') {
    return <span className="font-medium text-foreground">{rule.name}</span>;
  }
  return (
    <span className="font-medium text-foreground">
      {ruleSummary({
        rule,
        agents: context.agents,
        actors: context.actors,
        departments: context.departments,
        statuses,
        labels,
        showTrigger: false,
      })}
    </span>
  );
}

function NextBody({
  detail,
  rules,
  statuses,
  labels,
  context,
}: {
  detail: GetIssueResponse;
  rules: BoardRuleRecord[];
  statuses: BoardStatus[];
  labels: IssueLabelRecord[];
  context: IssueDetailContext;
}) {
  const next = detail.issue.next;
  if (!next) {
    return <EmptyHint text="No next-step projection available." />;
  }
  const entryStatus = next.onStatusEntryStatusKey
    ? statusOf(statuses, next.onStatusEntryStatusKey)
    : undefined;
  const entryStatusLabel = entryStatus?.label ?? next.onStatusEntryStatusKey;
  return (
    <div className="flex flex-col gap-2">
      {next.reason ? <IssueReasonBadge reason={next.reason} /> : null}
      <NextList
        title="On run settle"
        empty="No run_settled rules will fire when the run settles."
        items={(next.onSettle ?? []).map((rule) => (
          <li key={rule.ruleId}>
            {ruleLabel(rule.ruleId, rules, statuses, labels, context)}
            {` — outcomes ${rule.outcomes.join(', ')}, assigns ${rule.assignee?.displayName ?? 'nobody'}`}
          </li>
        ))}
      />
      <NextList
        title="On status entry"
        empty="No rules will fire on entering the next status."
        items={(next.onStatusEntry ?? []).map((rule) => (
          <li key={rule.ruleId}>
            {ruleLabel(rule.ruleId, rules, statuses, labels, context)}
            {entryStatusLabel ? ` — on entering ${entryStatusLabel}` : null}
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

function AttemptsBody({
  detail,
  statuses,
  context,
}: {
  detail: GetIssueResponse;
  statuses: BoardStatus[];
  context: IssueDetailContext;
}) {
  const statusEntries = Object.entries(detail.issue.attemptsByStatus ?? {});
  const assigneeEntries = Object.entries(detail.issue.attemptsByAssignee ?? {});
  if (statusEntries.length === 0 && assigneeEntries.length === 0) {
    return <EmptyHint text="No terminal runs recorded yet." />;
  }
  return (
    <div className="flex flex-col gap-2">
      {statusEntries.length > 0 ? (
        <KeyValueList
          title="By status"
          entries={statusEntries.map(([key, count]) => [
            statusOf(statuses, key)?.label ?? key,
            count,
          ])}
        />
      ) : null}
      {assigneeEntries.length > 0 ? (
        <KeyValueList
          title="By assignee"
          entries={assigneeEntries.map(([key, count]) => [
            assigneeName(key, context) ?? key,
            count,
          ])}
        />
      ) : null}
    </div>
  );
}

function assigneeName(assigneeId: string, context: IssueDetailContext): string | undefined {
  const agent = context.agents.find((item) => item.id === assigneeId);
  if (agent) {
    return agent.name;
  }
  const actor = context.actors.find((item) => item.id === assigneeId);
  return actor?.displayName;
}

function KeyValueList({ title, entries }: { title: string; entries: [string, number][] }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-[10px] text-muted-foreground uppercase tracking-wider">{title}</p>
      <ul className="flex flex-col gap-0.5 text-xs">
        {entries.map(([key, count]) => (
          <li key={key} className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate">{key}</span>
            <span className="shrink-0 text-muted-foreground">{count}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function LastRunBody({ detail, statuses }: { detail: GetIssueResponse; statuses: BoardStatus[] }) {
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
        {statusOf(statuses, lastRun.requestedStatus)?.label ?? lastRun.requestedStatus}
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
    <section
      className="flex flex-col gap-1.5 border-t pt-4"
      data-testid={`board-diagram-detail-${title}`}
    >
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
