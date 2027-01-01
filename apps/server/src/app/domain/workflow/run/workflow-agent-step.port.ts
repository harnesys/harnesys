import type { WorkflowJsonSchema, WorkspaceRef } from '@harnesys/contracts';
import type { PermissionMap } from 'harnesys';

export interface WorkflowAgentStepCapabilities {
  tools?: string[];
  disabledTools?: string[];
  allowedPacks?: string[];
  permissions?: PermissionMap;
}

export interface WorkflowAgentStepStartRequest {
  orgId: string;
  workflowRunId: string;
  stepPathKey: string;
  attempt: number;
  agentId: string;
  prompt: string;
  outputSchema?: WorkflowJsonSchema;
  modeId?: string;
  skills?: string[];
  workspaceRef?: WorkspaceRef;
  capabilities?: WorkflowAgentStepCapabilities;
  permissions?: PermissionMap;
  startedByUserId?: string;
  clientEventId?: string;
}

export interface WorkflowAgentStepUsage {
  modelCalls: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number;
}

export interface WorkflowAgentStepError {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface WorkflowAgentStepInterrupt {
  askId: string;
  reason?: string;
  source?: string;
  tool?: {
    name: string;
    input: unknown;
    toolCallId: string;
    operation?: string;
    subject?: unknown;
  };
  schema?: Record<string, unknown>;
}

export interface WorkflowAgentStepUsageState {
  threadId: string;
  runId: string;
  usage: WorkflowAgentStepUsage;
  /** ISO timestamp when the child run was first started, if known. */
  startedAt?: string;
  /** ISO timestamp when the child run reached a terminal state, if known. */
  completedAt?: string;
}

export type WorkflowAgentStepState =
  | (WorkflowAgentStepUsageState & {
      status: 'completed';
      output: unknown;
      structured?: unknown;
      text?: string;
    })
  | (WorkflowAgentStepUsageState & {
      status: 'failed';
      error: WorkflowAgentStepError;
    })
  | (WorkflowAgentStepUsageState & {
      status: 'cancelled';
      reason?: string;
    })
  | (WorkflowAgentStepUsageState & {
      status: 'needs_input';
      interrupt: WorkflowAgentStepInterrupt;
    })
  | (WorkflowAgentStepUsageState & {
      status: 'waiting';
      wakeKey?: string;
      fireAt?: number;
    })
  | (WorkflowAgentStepUsageState & {
      status: 'queued' | 'running';
      waitingForProfileId?: string;
    })
  | (WorkflowAgentStepUsageState & {
      status: 'deferred';
      code: string;
      reason: string;
      details?: Record<string, unknown>;
    })
  | (WorkflowAgentStepUsageState & {
      status: 'unknown';
    });

export interface WorkflowAgentStepStartOutcome {
  threadId: string;
  runId: string;
  state: WorkflowAgentStepState;
}

export interface WorkflowAgentStepInspectInput {
  orgId: string;
  runId: string;
  threadId?: string;
  outputSchema?: WorkflowJsonSchema;
}

export interface WorkflowAgentStepCancelInput {
  orgId: string;
  threadId: string;
  runId: string;
  reason?: string;
}

export abstract class WorkflowAgentStepPort {
  abstract start(request: WorkflowAgentStepStartRequest): Promise<WorkflowAgentStepStartOutcome>;
  abstract inspect(input: WorkflowAgentStepInspectInput): Promise<WorkflowAgentStepState>;
  abstract cancel(input: WorkflowAgentStepCancelInput): Promise<boolean>;
}
