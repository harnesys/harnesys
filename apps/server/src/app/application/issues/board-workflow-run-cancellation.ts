import type { ScriptPhase } from '@harnesys/contracts';
import type { IssueWorkflowRun } from '../../domain/issue/issue-workflow-run.ts';
import { postBoardWorkflowComment } from './board-workflow-comment-writer.ts';
import type { BoardWorkflowRunRuntime } from './board-workflow-run-runtime.ts';
import { workflowCancelledSettlePatch } from './board-workflow-settlement.ts';

interface CancelBoardWorkflowsInput {
  phase?: ScriptPhase;
  reason?: string;
  /** Stale cancellations (move, archive, delete) must never run branches after they settle. */
  discard?: boolean;
}

interface CancelRowInput {
  orgId: string;
  issueId: string;
  row: IssueWorkflowRun;
  reason: string;
  now: string;
  discard: boolean;
}

export async function cancelBoardWorkflowsForIssue(
  runtime: BoardWorkflowRunRuntime,
  orgId: string,
  issueId: string,
  input: CancelBoardWorkflowsInput = {},
): Promise<void> {
  const activeRows = await runtime.runs.listActive(orgId, issueId).catch(() => []);
  const rows = activeRows.filter((run) => input.phase === undefined || run.phase === input.phase);
  if (rows.length === 0) {
    return;
  }
  const reason = input.reason ?? 'cancelled';
  const now = new Date().toISOString();
  for (const row of rows) {
    await cancelBoardWorkflowRow(runtime, {
      orgId,
      issueId,
      row,
      reason,
      now,
      discard: input.discard === true,
    });
  }
}

async function cancelBoardWorkflowRow(
  runtime: BoardWorkflowRunRuntime,
  input: CancelRowInput,
): Promise<void> {
  const { orgId, issueId, row, reason, now, discard } = input;
  try {
    await runtime.workflows.cancel?.({ orgId, runId: row.runId, reason });
  } catch (error) {
    runtime.logger.warn(
      {
        orgId,
        issueId,
        runId: row.runId,
        error: error instanceof Error ? error.message : String(error),
      },
      'board workflow could not be cancelled in the workflow runtime',
    );
  }
  const settled = await runtime.runs
    .settle(orgId, row.id, workflowCancelledSettlePatch(reason, now))
    .catch(() => undefined);
  if (settled === undefined) {
    if (discard) {
      await runtime.runs.markHandled(orgId, row.id, now).catch(() => {});
    }
    return;
  }
  await postBoardWorkflowComment({
    orgId,
    run: settled,
    issues: runtime.issues,
    comments: runtime.comments,
    events: runtime.events,
    logger: runtime.logger,
  });
  if (discard) {
    await runtime.runs.markHandled(orgId, row.id, now).catch(() => {});
  } else if (!runtime.isShuttingDown()) {
    runtime.bus.emit(orgId, settled);
  }
}
