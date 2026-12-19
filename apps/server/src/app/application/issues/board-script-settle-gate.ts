import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { ResolvedFire } from '../../domain/issue/resolve-fire.ts';
import {
  gateRequestBlockReasonOrFallback,
  isScriptBlockReason,
} from './board-script-gate-rules.ts';
import type { BoardScriptRunService } from './board-script-run.service.ts';
import { gateScriptRequested } from './board-script-schedule.ts';

export interface SettledGateBlock {
  gateRequested: boolean;
  blockedReason: string | null;
  nextBlockedReason: string | null | undefined;
}

export async function resolveSettledGateBlock(input: {
  scripts: BoardScriptRunService | undefined;
  orgId: string;
  issue: IssueRecord;
  resolved: Pick<ResolvedFire, 'scriptRuns'>;
  finalStatusKey: string;
}): Promise<SettledGateBlock> {
  const gateRequested = await gateScriptRequested(
    input.scripts,
    input.orgId,
    input.issue.id,
    input.resolved.scriptRuns,
    input.finalStatusKey,
  );
  if (gateRequested) {
    const blockedReason = await gateRequestBlockReasonOrFallback(
      input.scripts,
      input.orgId,
      input.issue,
      input.resolved.scriptRuns,
      input.finalStatusKey,
    );
    return { gateRequested, blockedReason, nextBlockedReason: blockedReason };
  }
  return {
    gateRequested,
    blockedReason: null,
    nextBlockedReason: isScriptBlockReason(input.issue.blockedReason) ? null : undefined,
  };
}

export async function cancelSettledGateOnMove(
  scripts: BoardScriptRunService | undefined,
  orgId: string,
  issueId: string,
  fromStatusKey: string,
  toStatusKey: string,
): Promise<void> {
  if (scripts === undefined || fromStatusKey === toStatusKey) {
    return;
  }
  if (typeof (scripts as { cancelForIssue?: unknown }).cancelForIssue !== 'function') {
    return;
  }
  await scripts.cancelForIssue(orgId, issueId, {
    phase: 'gate',
    reason: `card moved from ${fromStatusKey} to ${toStatusKey}`,
    discard: true,
  });
}
