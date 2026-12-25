import type {
  AgentGenerationSettings,
  WorkflowJsonSchema,
  WorkflowLlmCallCompletedPayload,
  WorkflowLlmCallStartedPayload,
  WorkflowLlmToolCompletedPayload,
  WorkflowLlmToolStartedPayload,
} from '@harnesys/contracts';

export type WorkflowLlmStepErrorCode =
  | 'llm_failed'
  | 'llm_timeout'
  | 'llm_truncated'
  | 'permission_denied';

export class WorkflowLlmStepError extends Error {
  usage?: WorkflowLlmStepUsage;

  constructor(
    readonly code: WorkflowLlmStepErrorCode,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'WorkflowLlmStepError';
  }
}

export interface WorkflowLlmStepUsage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  cost?: number;
}

export type WorkflowLlmTraceEvent =
  | { type: 'llm.call.started'; payload: WorkflowLlmCallStartedPayload }
  | { type: 'llm.call.completed'; payload: WorkflowLlmCallCompletedPayload }
  | { type: 'llm.tool_call.started'; payload: WorkflowLlmToolStartedPayload }
  | { type: 'llm.tool_call.completed'; payload: WorkflowLlmToolCompletedPayload };

export type WorkflowLlmTraceSink = (event: WorkflowLlmTraceEvent) => void | Promise<void>;

export interface WorkflowLlmActor {
  kind: string;
  id: string;
  agentId?: string;
}

export interface WorkflowLlmStepRequest {
  orgId: string;
  /** Workflow run id; also used as the usage attribution fallback. */
  runId: string;
  workflowRunId?: string;
  nodeId: string;
  pathKey: string;
  attempt: number;
  prompt: string;
  /** Explicit model as "provider/model"; omitted uses the project default chat model. */
  model?: string;
  effort?: string;
  generation?: AgentGenerationSettings;
  tools?: string[];
  outputSchema?: WorkflowJsonSchema;
  maxToolSteps?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  actor?: WorkflowLlmActor;
  threadId?: string;
  onTrace?: WorkflowLlmTraceSink;
}

export interface WorkflowLlmStepOutput {
  text: string;
  structured?: unknown;
  model: { provider: string; model: string };
  usage: WorkflowLlmStepUsage;
  toolCalls: number;
}

export abstract class WorkflowLlmStepPort {
  abstract run(request: WorkflowLlmStepRequest): Promise<WorkflowLlmStepOutput>;
}
