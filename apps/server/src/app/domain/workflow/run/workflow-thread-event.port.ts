import type {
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

/**
 * Records a `kind: 'workflow'` thread event in the user's origin thread when a
 * workflow run is created from chat. Subflows and hidden workflow threads must
 * never receive the event.
 */
export abstract class WorkflowThreadEventPort {
  abstract recordRunStarted(input: WorkflowRunStartedThreadEventInput): Promise<void>;
}
