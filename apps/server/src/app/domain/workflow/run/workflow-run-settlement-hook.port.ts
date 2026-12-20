import type {
  WorkflowOutcome,
  WorkflowRunOrigin,
  WorkflowRunOriginRef,
  WorkflowStopReason,
  WorkflowTerminalRunStatus,
} from '@harnesys/contracts';

export interface WorkflowRunSettledEvent {
  orgId: string;
  runId: string;
  workflowId: string;
  versionId: string;
  status: WorkflowTerminalRunStatus;
  outcome: WorkflowOutcome;
  verdict: string | null;
  stopReason: WorkflowStopReason | null;
  errorCode: string | null;
  origin: WorkflowRunOrigin;
  originRef?: WorkflowRunOriginRef;
  parentRunId: string | null;
  parentStepPath: string | null;
  settledAt: string;
}

/**
 * Settlement hook used by IS to settle `issue_workflow_runs` (matchedRuleId/handledAt).
 * Runtime calls it once when a run reaches a terminal status.
 */
export abstract class WorkflowRunSettlementHookPort {
  abstract onRunSettled(event: WorkflowRunSettledEvent): Promise<void>;
}

export class NoopWorkflowRunSettlementHook extends WorkflowRunSettlementHookPort {
  override async onRunSettled(_event: WorkflowRunSettledEvent): Promise<void> {}
}
