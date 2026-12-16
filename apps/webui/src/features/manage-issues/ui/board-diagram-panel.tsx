import type { ActorPublic, EscalationPolicyPublic } from '@harnesys/contracts';
import type { BoardStatus, IssueLabelRecord } from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import { XIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Agent } from '@/entities/agent';
import type { Department } from '@/entities/department';
import {
  escalationPoliciesQuery,
  escalationStepActionLabel,
  formatEscalationOffset,
} from '@/entities/escalation';
import { Button } from '@/shared/ui/button';
import type { BoardEventRule } from '../model/board-event-rules';
import { describeCondition } from '../model/rule-summary';
import { type RuleContext, RuleSummaryLine, ruleName } from './board-diagram-rule-info';

export function BoardDiagramEventPanel({
  orgId,
  boardId,
  eventRules,
  agents,
  actors,
  departments,
  statuses,
  labels,
  onClose,
}: {
  orgId: string;
  boardId: string;
  eventRules: BoardEventRule[];
  agents: Agent[];
  actors: readonly ActorPublic[];
  departments: readonly Department[];
  statuses: BoardStatus[];
  labels: IssueLabelRecord[];
  onClose?: () => void;
}) {
  const context: RuleContext = { agents, actors, departments, statuses, labels };
  const policies = useQuery(escalationPoliciesQuery(orgId));
  const watchdogs = (policies.data?.items ?? []).filter(
    (policy) => policy.boardId === boardId && policy.event === 'issue.status_aged',
  );
  let watchdogBody: ReactNode;
  if (policies.isPending) {
    watchdogBody = <p className="text-muted-foreground text-xs">Loading watchdog policies…</p>;
  } else if (policies.isError) {
    watchdogBody = (
      <p className="text-muted-foreground text-xs">Watchdog policies are unavailable right now.</p>
    );
  } else if (watchdogs.length === 0) {
    watchdogBody = (
      <p className="text-center text-muted-foreground text-xs">No watchdog on this board yet.</p>
    );
  } else {
    watchdogBody = watchdogs.map((policy) => (
      <WatchdogRow key={policy.id} policy={policy} statuses={statuses} />
    ));
  }
  return (
    <aside
      aria-label="Event rules"
      className="flex h-full min-h-0 w-full shrink-0 flex-col gap-2 overflow-y-auto border-l p-3 md:w-72"
      data-testid="board-diagram-event-panel"
    >
      <div className="flex items-center gap-2">
        <h2 className="font-medium text-foreground text-xs uppercase tracking-wider">
          Event rules
        </h2>
        <span className="rounded bg-muted px-1.5 py-0 font-mono text-[10px] text-muted-foreground">
          {eventRules.length}
        </span>
        {onClose ? (
          <Button
            size="sm"
            variant="ghost"
            className="ml-auto size-6 p-0"
            title="Close event rules"
            aria-label="Close event rules"
            onClick={onClose}
          >
            <XIcon aria-hidden="true" className="size-3.5" />
          </Button>
        ) : null}
      </div>
      <p className="text-[10px] text-muted-foreground/70 leading-snug">
        These rules fire on events, not on status entry — they are not edges on the card graph.
      </p>
      {eventRules.length === 0 ? (
        <p className="mt-4 text-center text-muted-foreground text-xs">
          No event rules on this board yet.
        </p>
      ) : (
        eventRules.map(({ rule, triggerKind }) => (
          <div
            key={rule.id}
            className="flex flex-col gap-1 rounded-lg border bg-sidebar/25 px-3 py-2"
            data-testid={`board-diagram-event-${triggerKind}`}
          >
            <div className="flex min-w-0 items-center gap-2">
              <span className="shrink-0 rounded bg-muted px-1.5 py-0 text-[9px] text-muted-foreground uppercase">
                {triggerKind}
              </span>
              <span className="min-w-0 truncate font-medium text-foreground text-xs">
                {ruleName(rule)}
              </span>
            </div>
            <RuleSummaryLine rule={rule} context={context} />
            {rule.conditions.length > 0 ? (
              <div className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                {rule.conditions.map((condition, index) => (
                  <span key={index}>{describeCondition(condition, labels)}</span>
                ))}
              </div>
            ) : null}
          </div>
        ))
      )}
      <div className="mt-2 flex flex-col gap-2 border-t pt-2">
        <div className="flex items-center gap-2">
          <h2 className="font-medium text-foreground text-xs uppercase tracking-wider">
            Watchdogs
          </h2>
          <span className="rounded bg-muted px-1.5 py-0 font-mono text-[10px] text-muted-foreground">
            {watchdogs.length}
          </span>
        </div>
        <p className="text-[10px] text-muted-foreground/70 leading-snug">
          Board-scope status-age policies watch how long a card sits in a column; they are not part
          of the card graph.
        </p>
        {watchdogBody}
      </div>
    </aside>
  );
}

function WatchdogRow({
  policy,
  statuses,
}: {
  policy: EscalationPolicyPublic;
  statuses: BoardStatus[];
}) {
  const firstStep = [...policy.steps].sort((a, b) => a.position - b.position)[0];
  return (
    <div
      className="flex flex-col gap-1 rounded-lg border bg-sidebar/25 px-3 py-2"
      data-testid={`board-diagram-watchdog-${policy.id}`}
    >
      <div className="flex min-w-0 items-center gap-2">
        <span className="shrink-0 rounded bg-muted px-1.5 py-0 text-[9px] text-muted-foreground uppercase">
          {policy.enabled ? 'status aged' : 'status aged · off'}
        </span>
        <span className="min-w-0 truncate font-medium text-foreground text-xs">{policy.name}</span>
      </div>
      <div className="flex flex-wrap gap-1">
        {(policy.statuses ?? []).map((key) => (
          <span
            key={key}
            className="rounded bg-muted px-1.5 py-0 font-mono text-[10px] text-muted-foreground"
          >
            {statuses.find((status) => status.key === key)?.label ?? key}
          </span>
        ))}
      </div>
      {firstStep === undefined ? null : (
        <span className="text-[10px] text-muted-foreground">
          {formatEscalationOffset(firstStep.afterMinutes)} → {escalationStepActionLabel(firstStep)}
        </span>
      )}
    </div>
  );
}
