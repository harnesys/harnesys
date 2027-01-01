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
  skills?: string[];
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

export interface WorkflowAgentStepStateBase {
  threadId: string;
  runId: string;
  usage: WorkflowAgentStepUsage;
  /** ISO timestamp when the child run was first started, if known. */
  startedAt?: string;
  /** ISO timestamp when the child run reached a terminal state, if known. */
  completedAt?: string;
}

export type WorkflowAgentStepState =
  | (WorkflowAgentStepStateBase & {
      status: 'completed';
      output: unknown;
      structured?: unknown;
      text?: string;
    })
  | (WorkflowAgentStepStateBase & {
      status: 'failed';
      error: WorkflowAgentStepError;
    })
  | (WorkflowAgentStepStateBase & {
      status: 'cancelled';
      reason?: string;
    })
  | (WorkflowAgentStepStateBase & {
      status: 'needs_input';
      interrupt: WorkflowAgentStepInterrupt;
    })
  | (WorkflowAgentStepStateBase & {
      status: 'waiting';
      wakeKey?: string;
      fireAt?: number;
    })
  | (WorkflowAgentStepStateBase & {
      status: 'queued' | 'running';
      waitingForProfileId?: string;
    })
  | (WorkflowAgentStepStateBase & {
      status: 'deferred';
      code: string;
      reason: string;
      details?: Record<string, unknown>;
    })
  | (WorkflowAgentStepStateBase & {
      status: 'unknown';
    });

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
