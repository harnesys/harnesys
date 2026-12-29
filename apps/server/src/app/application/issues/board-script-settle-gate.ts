import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { ResolvedFire } from '../../domain/issue/resolve-fire.ts';
import { gateRequestBlockReasonOrFallback, gatesRequested } from './board-gates.ts';
import type { BoardScriptRunService } from './board-script-run.service.ts';
import { isGateBlockReason } from './board-workflow-gate-rules.ts';
import type { BoardWorkflowRunService } from './board-workflow-run.service.ts';

export interface SettledGateBlock {
  gateRequested: boolean;
  blockedReason: string | null;
  nextBlockedReason: string | null | undefined;
}

export async function resolveSettledGateBlock(input: {
  scripts: BoardScriptRunService | undefined;
  workflows?: BoardWorkflowRunService | undefined;
  orgId: string;
  issue: IssueRecord;
  resolved: Pick<ResolvedFire, 'scriptRuns' | 'workflowRuns'>;
  finalStatusKey: string;
}): Promise<SettledGateBlock> {
  const gates = { scripts: input.scripts, workflows: input.workflows };
  const gateRequested = await gatesRequested(
    gates,
    input.orgId,
    input.issue.id,
    input.resolved,
    input.finalStatusKey,
  );
  if (gateRequested) {
    const blockedReason = await gateRequestBlockReasonOrFallback(
      gates,
      input.orgId,
      input.issue,
      input.resolved,
      input.finalStatusKey,
    );
    return { gateRequested, blockedReason, nextBlockedReason: blockedReason };
  }
  return {
    gateRequested,
    blockedReason: null,
    nextBlockedReason: isGateBlockReason(input.issue.blockedReason) ? null : undefined,
  };
}

export async function cancelSettledGateOnMove(input: {
  scripts: BoardScriptRunService | undefined;
  orgId: string;
  issueId: string;
  fromStatusKey: string;
  toStatusKey: string;
  workflows?: BoardWorkflowRunService | undefined;
}): Promise<void> {
  const { scripts, orgId, issueId, fromStatusKey, toStatusKey, workflows } = input;
  if (fromStatusKey === toStatusKey) {
    return;
  }
  const reason = `card moved from ${fromStatusKey} to ${toStatusKey}`;
  if (
    scripts !== undefined &&
    typeof (scripts as { cancelForIssue?: unknown }).cancelForIssue === 'function'
  ) {
    await scripts.cancelForIssue(orgId, issueId, { phase: 'gate', reason, discard: true });
  }
  await workflows?.cancelForIssue(orgId, issueId, { phase: 'gate', reason, discard: true });
}
