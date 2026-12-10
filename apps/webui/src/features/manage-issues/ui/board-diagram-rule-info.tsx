import type { ActorPublic, GuardCheckType, GuardOnFail, RuleGuard } from '@harnesys/contracts';
import type { BoardRuleRecord, BoardStatus, IssueLabelRecord } from '@harnesys/studio-shared';
import type { Agent } from '@/entities/agent';
import type { Department } from '@/entities/department';
import type { BoardGraphEdge, BoardGraphEventTriggerKind } from '../model/board-graph';
import { ruleSummary } from '../model/rule-summary';

const GUARD_TEXT: Record<GuardCheckType, string> = {
  has_source: 'Has source file',
  has_branch: 'Has branch',
  has_label: 'Has label',
  has_not_label: 'Does not have label',
  no_open_blockers: 'No open blockers',
};

const ON_FAIL_TEXT: Record<GuardOnFail, string> = {
  block: 'otherwise blocks',
  needs_owner: 'otherwise needs owner approval',
  skip: 'otherwise skips the rule',
};

export const EVENT_TRIGGER_TEXT: Record<BoardGraphEventTriggerKind, string> = {
  issue_created: 'When created',
  run_settled: 'When a run settles',
};

export interface RuleContext {
  agents: Agent[];
  actors: readonly ActorPublic[];
  departments: readonly Department[];
  statuses: BoardStatus[];
  labels: IssueLabelRecord[];
}

export function guardText(guard: RuleGuard, labels: IssueLabelRecord[]): string {
  const { check } = guard;
  let text = GUARD_TEXT[check.type];
  if (check.type === 'has_label' || check.type === 'has_not_label') {
    const title = labels.find((label) => label.id === check.labelId)?.title ?? 'label';
    text = `${text} "${title}"`;
  }
  return `${text} — ${ON_FAIL_TEXT[guard.onFail]}`;
}

export function ruleName(rule: BoardRuleRecord): string {
  return rule.name ?? 'Unnamed rule';
}

export function RuleSummaryLine({
  rule,
  context,
}: {
  rule: BoardRuleRecord;
  context: RuleContext;
}) {
  const summary = ruleSummary({ rule, ...context, showTrigger: false });
  return <span>{summary}</span>;
}

export function EdgeRuleTooltip({ edge, context }: { edge: BoardGraphEdge; context: RuleContext }) {
  return (
    <span className="flex flex-col items-start gap-1 text-left">
      <span className="font-medium text-foreground">{ruleName(edge.rule)}</span>
      <RuleSummaryLine rule={edge.rule} context={context} />
      {edge.rule.guards.length > 0 ? (
        <span className="flex flex-col gap-0.5 text-muted-foreground">
          {edge.rule.guards.map((guard, index) => (
            <span key={index}>Guard: {guardText(guard, context.labels)}</span>
          ))}
        </span>
      ) : null}
    </span>
  );
}
