import type { RuleCondition } from '@harnesys/contracts';
import type { EngineIssue, EngineRefs } from './rule-engine.types.ts';

export type ConditionResult = 'matched' | 'no-match' | 'dead-ref';

export function conditionUsesLabel(condition: RuleCondition): condition is RuleCondition & {
  labelId: string;
} {
  return condition.type === 'has_label' || condition.type === 'has_not_label';
}

function conditionMatches(condition: RuleCondition, issue: EngineIssue, refs: EngineRefs): boolean {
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
  }
}

export function evaluateConditions(
  conditions: RuleCondition[],
  issue: EngineIssue,
  refs: EngineRefs,
): ConditionResult {
  const hasDeadRef = conditions.some(
    (condition) => conditionUsesLabel(condition) && !refs.labelExists(condition.labelId),
  );
  if (hasDeadRef) {
    return 'dead-ref';
  }
  return conditions.every((condition) => conditionMatches(condition, issue, refs))
    ? 'matched'
    : 'no-match';
}
