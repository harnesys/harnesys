import type { IssueExecutionPublic } from '@harnesys/contracts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';

export function toExecutionPublic(execution: IssueExecution): IssueExecutionPublic {
  return {
    id: execution.id,
    issueId: execution.issueId,
    runId: execution.runId,
    agentId: execution.agentId,
    worktreeId: execution.worktreeId,
    state: execution.state,
    requestedStatus: execution.requestedStatus,
    ruleId: execution.ruleId,
    profileId: execution.profileId,
    correlationId: execution.correlationId,
    createdAt: execution.createdAt,
    updatedAt: execution.updatedAt,
  };
}
