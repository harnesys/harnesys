import type { IssueDependencyPublic, IssuePublic, RuleTrace } from '@harnesys/contracts';
import {
  type IssueFireSuppression,
  type IssueToolRow,
  type IssueTransitionResult,
  toIssueToolRow,
} from 'harnesys';

export function toToolIssue(
  issue: IssuePublic & { dependencies?: IssueDependencyPublic[] },
): IssueToolRow {
  return toIssueToolRow({
    ...issue,
    assigneeAgentId:
      issue.assignee?.kind === 'agent' && issue.dispatch.kind === 'agent'
        ? issue.dispatch.agentId
        : null,
  });
}

export function toToolTransition(
  result: IssuePublic & {
    fireSuppressed?: IssueFireSuppression;
    ruleTrace?: RuleTrace;
  },
): IssueTransitionResult {
  return toToolIssue(result);
}
