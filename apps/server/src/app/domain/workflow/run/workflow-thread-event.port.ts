import type {
  WorkflowOutcome,
  WorkflowRunOrigin,
  WorkflowRunOriginRef,
  WorkflowRunStatus,
} from '@harnesys/contracts';

export interface WorkflowRunStartedThreadEventInput {
  orgId: string;
  runId: string;
  workflowId: string;
  workflowName: string;
  status: WorkflowRunStatus;
  origin: WorkflowRunOrigin;
  originRef?: WorkflowRunOriginRef;
  at: string;
}

export interface WorkflowRunSettledThreadEventInput extends WorkflowRunStartedThreadEventInput {
  outcome?: WorkflowOutcome | null;
  stopReason?: string | null;
  verdict?: string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
}

/**
 * Records `kind: 'workflow'` thread events in the user's origin thread when a
 * workflow run is created or settles from chat. Subflows and hidden workflow
 * threads must never receive these events.
 */
export abstract class WorkflowThreadEventPort {
  abstract recordRunStarted(input: WorkflowRunStartedThreadEventInput): Promise<void>;
  abstract recordRunSettled(input: WorkflowRunSettledThreadEventInput): Promise<void>;
}
