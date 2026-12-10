import type { ActorPublic } from '@harnesys/contracts';
import type { BoardRuleRecord, BoardStatus, IssueLabelRecord } from '@harnesys/studio-shared';
import type { Agent } from '@/entities/agent';
import type { Department } from '@/entities/department';
import { ruleSummary } from '../model/rule-summary';

export interface RuleContext {
  agents: Agent[];
  actors: readonly ActorPublic[];
  departments: readonly Department[];
  statuses: BoardStatus[];
  labels: IssueLabelRecord[];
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
