import type { Logger } from '@harnesys/brix';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { ResolvedFire } from '../../domain/issue/resolve-fire.ts';
import type { BoardWorkflowRunService } from './board-workflow-run.service.ts';

export async function gateWorkflowRequested(
  workflows: BoardWorkflowRunService | undefined,
  orgId: string,
  issueId: string,
  workflowRuns: readonly { phase: string }[],
  statusKey?: string,
): Promise<boolean> {
  if (workflowRuns.some((run) => run.phase === 'gate')) {
    return true;
  }
  return workflows !== undefined && (await workflows.hasActiveGate(orgId, issueId, statusKey));
}

export async function scheduleResolvedWorkflows(input: {
  workflows: BoardWorkflowRunService | undefined;
  orgId: string;
  issue: IssueRecord;
  board: Pick<IssueBoardRecord, 'id' | 'name'>;
  resolved: Pick<ResolvedFire, 'workflowRuns'>;
  sourceToken?: string;
  log: Logger;
}): Promise<void> {
  if (input.workflows === undefined || input.resolved.workflowRuns.length === 0) {
    return;
  }
  try {
    await input.workflows.schedule({
      orgId: input.orgId,
      issue: input.issue,
      board: input.board,
      requests: input.resolved.workflowRuns.map((run) => ({
        ruleId: run.ruleId,
        step: run.step,
        workflowId: run.workflowId,
        ...(run.workflowVersion === undefined ? {} : { workflowVersion: run.workflowVersion }),
        ...(run.args === undefined ? {} : { args: run.args }),
        verdicts: run.verdicts,
        phase: run.phase,
        comment: run.comment,
      })),
      ...(input.sourceToken === undefined ? {} : { sourceToken: input.sourceToken }),
    });
  } catch (error) {
    input.log.warn(
      {
        orgId: input.orgId,
        issueId: input.issue.id,
        error: error instanceof Error ? error.message : String(error),
      },
      'board workflow steps could not be scheduled',
    );
  }
}

export async function cancelResolvedGateWorkflows(input: {
  workflows: BoardWorkflowRunService | undefined;
  orgId: string;
  issueId: string;
  finalStatusKey: string;
  previousStatusKey: string;
}): Promise<void> {
  const { workflows, orgId, issueId, finalStatusKey, previousStatusKey } = input;
  if (workflows === undefined || finalStatusKey === previousStatusKey) {
    return;
  }
  await workflows.cancelForIssue(orgId, issueId, {
    phase: 'gate',
    reason: `card moved from ${previousStatusKey} to ${finalStatusKey}`,
    discard: true,
  });
}
