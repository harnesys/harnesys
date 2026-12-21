import type {
  DecisionModelRef,
  DecisionQuestions,
  WorkflowDecisionOutput,
} from '@harnesys/contracts';

export type WorkflowDecisionStepErrorCode = 'decision_failed' | 'decision_timeout';

export class WorkflowDecisionStepError extends Error {
  constructor(
    readonly code: WorkflowDecisionStepErrorCode,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'WorkflowDecisionStepError';
  }
}

export interface WorkflowDecisionStepRequest {
  orgId: string;
  /** Workflow run id; also used as the usage attribution fallback. */
  runId: string;
  workflowRunId?: string;
  nodeId: string;
  pathKey: string;
  attempt: number;
  state: string | Record<string, unknown>;
  images?: string[];
  questions: DecisionQuestions;
  model?: DecisionModelRef;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export abstract class WorkflowDecisionStepPort {
  abstract evaluate(request: WorkflowDecisionStepRequest): Promise<WorkflowDecisionOutput>;
}
