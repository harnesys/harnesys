import type { IssuePublic, RuleTrace } from '@harnesys/contracts';
import type { IssueFireSuppression, IssueRecord, IssueTransitionResult } from 'harnesys';

export function toToolIssue(issue: IssuePublic): IssueRecord {
  return {
    ...issue,
    assigneeAgentId:
      issue.assignee?.kind === 'agent' && issue.dispatch.kind === 'agent'
        ? issue.dispatch.agentId
        : null,
  };
}

export function toToolTransition(
  result: IssuePublic & {
    fireSuppressed?: IssueFireSuppression;
    ruleTrace?: RuleTrace;
  },
): IssueTransitionResult {
  return {
    ...result,
    assigneeAgentId:
      result.assignee?.kind === 'agent' && result.dispatch.kind === 'agent'
        ? result.dispatch.agentId
        : null,
  };
}
