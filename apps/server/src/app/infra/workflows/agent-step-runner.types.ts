import type { WorkspaceRef } from '@harnesys/contracts';
import type { PermissionMap } from 'harnesys';
import type { RunCancellationService } from '../../application/threads/run-cancellation.service.ts';
import type { SendThreadRunUseCase } from '../../application/threads/send-thread-run.use-case.ts';
import type { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import type { AgentStepAdmissionPort } from '../../domain/fleet/agent-step-admission.port.ts';
import type { PlacementTrigger } from '../../domain/fleet/pending-placement.ts';
import type { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import type { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import type { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';

export interface WorkflowAgentStepCapabilities {
  /** Strict subset allowlist of tool names; intersect with the agent's own set. */
  tools?: string[];
  /** Additional tools removed for this step. */
  disabledTools?: string[];
  /** Strict subset allowlist of pack names; other declared packs are disabled. */
  allowedPacks?: string[];
  /** Extra permission constraints intersected with the agent policy. */
  permissions?: PermissionMap;
}

export interface WorkflowAgentStepStartRequest {
  orgId: string;
  workflowRunId: string;
  stepPathKey: string;
  attempt: number;
  agentId: string;
  prompt: string;
  outputSchema?: Record<string, unknown>;
  modeId?: string;
  workspaceRef?: WorkspaceRef;
  capabilities?: WorkflowAgentStepCapabilities;
  permissions?: PermissionMap;
  trigger?: PlacementTrigger;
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

export interface WorkflowAgentStepError {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export type WorkflowAgentStepState =
  | {
      status: 'completed';
      threadId: string;
      runId: string;
      output: unknown;
      structured?: unknown;
      text?: string;
      usage: WorkflowAgentStepUsage;
    }
  | {
      status: 'failed';
      threadId: string;
      runId: string;
      error: WorkflowAgentStepError;
      usage: WorkflowAgentStepUsage;
    }
  | {
      status: 'cancelled';
      threadId: string;
      runId: string;
      reason?: string;
      usage: WorkflowAgentStepUsage;
    }
  | {
      status: 'needs_input';
      threadId: string;
      runId: string;
      interrupt: WorkflowAgentStepInterrupt;
      usage: WorkflowAgentStepUsage;
    }
  | {
      status: 'waiting';
      threadId: string;
      runId: string;
      wakeKey?: string;
      fireAt?: number;
      usage: WorkflowAgentStepUsage;
    }
  | {
      status: 'queued' | 'running';
      threadId: string;
      runId: string;
      waitingForProfileId?: string;
      usage: WorkflowAgentStepUsage;
    }
  | {
      status: 'deferred';
      threadId: string;
      runId: string;
      code: string;
      reason: string;
      details?: Record<string, unknown>;
      usage: WorkflowAgentStepUsage;
    }
  | {
      status: 'unknown';
      threadId: string;
      runId: string;
      usage: WorkflowAgentStepUsage;
    };

export interface WorkflowAgentStepStartOutcome {
  /** Deterministic hidden thread and run ids for this attempt. */
  threadId: string;
  runId: string;
  state: WorkflowAgentStepState;
}

export interface WorkflowAgentStepInspectInput {
  orgId: string;
  runId: string;
  threadId?: string;
  outputSchema?: Record<string, unknown>;
}

export interface WorkflowAgentStepCancelInput {
  orgId: string;
  threadId: string;
  runId: string;
  reason?: string;
}

export interface WorkflowAgentStepRunnerDeps {
  threads: ThreadRepositoryPort;
  members: ThreadMemberRepositoryPort;
  actors: ActorDirectoryPort;
  agents: AgentRegistryPort;
  executor: LocalExecutorPort;
  sendThreadRun: Pick<SendThreadRunUseCase, 'executeWithDeferral'>;
  cancelRun?: Pick<RunCancellationService, 'cancel'>;
  admission?: AgentStepAdmissionPort;
  sleep?: (ms: number) => Promise<void>;
}
