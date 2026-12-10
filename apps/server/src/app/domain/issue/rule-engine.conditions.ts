import type { RuleAttemptsOp, RuleCondition } from '@harnesys/contracts';
import type { EngineIssue, EngineRefs, RuleAttemptsContext } from './rule-engine.types.ts';

export type ConditionResult = 'matched' | 'no-match' | 'dead-ref';

export function conditionUsesLabel(condition: RuleCondition): condition is RuleCondition & {
  labelId: string;
} {
  return condition.type === 'has_label' || condition.type === 'has_not_label';
}

function conditionMatches(
  condition: RuleCondition,
  issue: EngineIssue,
  refs: EngineRefs,
  ruleId: string | undefined,
): boolean {
  switch (condition.type) {
    case 'has_label':
      return issue.labels.includes(condition.labelId);
    case 'has_not_label':
      return !issue.labels.includes(condition.labelId);
    case 'has_priority':
      return issue.priority === condition.priority;
    case 'has_type':
      return issue.type === condition.issueType;
    case 'has_open_blockers':
      return issue.hasOpenBlockers === condition.value;
    case 'assignee_kind':
      return refs.assigneeKind(issue.assigneeActorId) === condition.value;
    case 'attempts':
      return attemptsMatch(condition, issue, ruleId);
  }
}

function attemptsMatch(
  condition: Extract<RuleCondition, { type: 'attempts' }>,
  issue: EngineIssue,
  ruleId: string | undefined,
): boolean {
  if (issue.attempts === undefined) {
    return false;
  }
  const current = attemptsOf(issue.attempts, condition.scope, ruleId);
  return compareAttempts(current, condition.op, condition.value);
}

function attemptsOf(
  attempts: RuleAttemptsContext,
  scope: 'status' | 'assignee' | 'rule',
  ruleId: string | undefined,
): number {
  if (scope === 'status') {
    return attempts.status;
  }
  if (scope === 'assignee') {
    return attempts.assignee;
  }
  return ruleId === undefined ? 0 : (attempts.byRule[ruleId] ?? 0);
}

function compareAttempts(current: number, op: RuleAttemptsOp, value: number): boolean {
  if (op === 'gte') {
    return current >= value;
  }
  return op === 'eq' ? current === value : current < value;
}

export function evaluateConditions(
  conditions: RuleCondition[],
  issue: EngineIssue,
  refs: EngineRefs,
  ruleId?: string,
): ConditionResult {
  const hasDeadRef = conditions.some(
    (condition) => conditionUsesLabel(condition) && !refs.labelExists(condition.labelId),
  );
  if (hasDeadRef) {
    return 'dead-ref';
  }
  return conditions.every((condition) => conditionMatches(condition, issue, refs, ruleId))
    ? 'matched'
    : 'no-match';
}
