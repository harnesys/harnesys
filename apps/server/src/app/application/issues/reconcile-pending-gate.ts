import type { IssueRecord } from '../../domain/issue/issue.ts';
import { persistScriptGateBlock } from './apply-dispatch-result.ts';
import { pendingGateBlockReason } from './board-script-gate-rules.ts';
import type { BoardScriptRunService } from './board-script-run.service.ts';
import { pendingWorkflowGateBlockReason } from './board-workflow-gate-rules.ts';
import type { BoardWorkflowRunService } from './board-workflow-run.service.ts';
import type { ReconcilerGateRequests } from './reconcile-issue-desired.ts';
import type { ReconcileStatePorts } from './reconcile-issue-state.ts';

export async function persistPendingGateBlock(input: {
  scripts: BoardScriptRunService | undefined;
  workflows: BoardWorkflowRunService | undefined;
  orgId: string;
  issue: IssueRecord;
  gateRequests: ReconcilerGateRequests;
  ports: ReconcileStatePorts;
}): Promise<boolean> {
  const { scripts, workflows, orgId, issue, gateRequests, ports } = input;
  const reason = await pendingGateReason({ scripts, workflows, orgId, issue, gateRequests });
  if (reason === null) {
    return false;
  }
  await persistScriptGateBlock({
    ports,
    orgId,
    issue,
    notification: reason,
    now: new Date().toISOString(),
  });
  return true;
}

async function pendingGateReason(input: {
  scripts: BoardScriptRunService | undefined;
  workflows: BoardWorkflowRunService | undefined;
  orgId: string;
  issue: IssueRecord;
  gateRequests: ReconcilerGateRequests;
}): Promise<string | null> {
  const { scripts, workflows, orgId, issue, gateRequests } = input;
  const statusKey = issue.statusKey;
  for (const step of gateRequests.scriptSteps) {
    if (!(await gateRecorded(scripts, orgId, issue, statusKey, step))) {
      return pendingGateBlockReason([{ step, phase: 'gate' }], statusKey);
    }
  }
  for (const step of gateRequests.workflowSteps) {
    if (!(await gateRecorded(workflows, orgId, issue, statusKey, step))) {
      return pendingWorkflowGateBlockReason([{ step, phase: 'gate' }], statusKey);
    }
  }
  return null;
}

async function gateRecorded(
  service: BoardScriptRunService | BoardWorkflowRunService | undefined,
  orgId: string,
  issue: IssueRecord,
  statusKey: string,
  step: string,
): Promise<boolean> {
  if (service === undefined) {
    return false;
  }
  return await service.hasGateForEntry(orgId, issue, statusKey, step);
}
