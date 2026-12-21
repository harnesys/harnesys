import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { EngineScriptRun, EngineWorkflowRun } from '../../domain/issue/rule-engine.types.ts';
import {
  pendingGateBlockReason,
  gateRequestBlockReason as scriptGateRequestBlockReason,
} from './board-script-gate-rules.ts';
import type { BoardScriptRunService } from './board-script-run.service.ts';
import {
  isGateBlockReason,
  pendingWorkflowGateBlockReason,
  workflowGateBlockReason,
} from './board-workflow-gate-rules.ts';
import type { BoardWorkflowRunService } from './board-workflow-run.service.ts';

export interface BoardGateServices {
  scripts?: BoardScriptRunService | undefined;
  workflows?: BoardWorkflowRunService | undefined;
}

export async function gatesRequested(
  gates: BoardGateServices,
  orgId: string,
  issueId: string,
  resolved: {
    scriptRuns: readonly EngineScriptRun[];
    workflowRuns: readonly EngineWorkflowRun[];
  },
  statusKey?: string,
): Promise<boolean> {
  if (resolved.scriptRuns.some((run) => run.phase === 'gate')) {
    return true;
  }
  if (resolved.workflowRuns.some((run) => run.phase === 'gate')) {
    return true;
  }
  if (
    gates.scripts !== undefined &&
    (await gates.scripts.hasActiveGate(orgId, issueId, statusKey))
  ) {
    return true;
  }
  return (
    gates.workflows !== undefined &&
    (await gates.workflows.hasActiveGate(orgId, issueId, statusKey))
  );
}

export async function gateRequestBlockReason(
  gates: BoardGateServices,
  orgId: string,
  issue: IssueRecord,
  resolved: {
    scriptRuns: readonly EngineScriptRun[];
    workflowRuns: readonly EngineWorkflowRun[];
  },
  statusKey = issue.statusKey,
): Promise<string | null> {
  const pendingScript = pendingGateBlockReason(resolved.scriptRuns, statusKey);
  if (pendingScript !== null) {
    return pendingScript;
  }
  const pendingWorkflow = pendingWorkflowGateBlockReason(resolved.workflowRuns, statusKey);
  if (pendingWorkflow !== null) {
    return pendingWorkflow;
  }
  const scriptReason = await scriptGateRequestBlockReason(
    gates.scripts,
    orgId,
    { ...issue, statusKey },
    [],
    statusKey,
  );
  if (scriptReason !== null) {
    return scriptReason;
  }
  return await workflowGateBlockReason(gates.workflows, orgId, { ...issue, statusKey });
}

export async function gateRequestBlockReasonOrFallback(
  gates: BoardGateServices,
  orgId: string,
  issue: IssueRecord,
  resolved: {
    scriptRuns: readonly EngineScriptRun[];
    workflowRuns: readonly EngineWorkflowRun[];
  },
  statusKey = issue.statusKey,
): Promise<string> {
  return (
    (await gateRequestBlockReason(gates, orgId, issue, resolved, statusKey)) ??
    (gates.scripts === undefined && gates.workflows !== undefined
      ? 'workflow gate is running; wait for it to settle before dispatching'
      : 'script gate is running; wait for it to settle before dispatching')
  );
}

export async function cancelGatesOnMove(
  gates: BoardGateServices,
  orgId: string,
  issueId: string,
  fromStatusKey: string,
  toStatusKey: string,
): Promise<void> {
  if (fromStatusKey === toStatusKey) {
    return;
  }
  const reason = `card moved from ${fromStatusKey} to ${toStatusKey}`;
  await gates.scripts?.cancelForIssue(orgId, issueId, {
    phase: 'gate',
    reason,
    discard: true,
  });
  await gates.workflows?.cancelForIssue(orgId, issueId, {
    phase: 'gate',
    reason,
    discard: true,
  });
}

export async function cancelAllGates(
  gates: BoardGateServices,
  orgId: string,
  issueId: string,
  reason: string,
): Promise<void> {
  await gates.scripts?.cancelForIssue(orgId, issueId, { reason, discard: true });
  await gates.workflows?.cancelForIssue(orgId, issueId, { reason, discard: true });
}

export function recognizeGateBlockedReason(reason: string | null): boolean {
  return isGateBlockReason(reason);
}
