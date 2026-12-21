import type {
  WorkflowErrorCode,
  WorkflowEventType,
  WorkflowNode,
  WorkflowRunError,
  WorkflowStopReason,
} from '@harnesys/contracts';
import type { CompiledWorkflowGraph, WorkflowExpressionContext } from 'harnesys';
import type {
  WorkflowAttemptPatch,
  WorkflowAttemptRecord,
  WorkflowRunPatch,
  WorkflowRunRecord,
  WorkflowStepPatch,
  WorkflowStepRecord,
} from '../../../domain/workflow/run/workflow-run.ts';
import type { WorkflowExecutionSession } from './workflow-execution.session.ts';

export interface AttemptUsagePatch {
  costUsd?: number;
  tokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
}

export type AttemptOutcome =
  | { kind: 'ok'; output: unknown; usage?: AttemptUsagePatch; artifactRefs?: string[] }
  | { kind: 'skipped'; output?: unknown; usage?: AttemptUsagePatch }
  | {
      kind: 'failed';
      error: WorkflowRunError;
      failureKind: 'failed' | 'timeout' | 'stalled' | 'invalid-output';
      usage?: AttemptUsagePatch;
    }
  | { kind: 'cancelled'; error?: WorkflowRunError; usage?: AttemptUsagePatch }
  | { kind: 'indeterminate'; error: WorkflowRunError; usage?: AttemptUsagePatch }
  | {
      kind: 'pending';
      stepStatus?: 'running' | 'waiting' | 'waiting_capacity';
      waitingReason?: string;
    };

export interface PreAttemptResult {
  kind: 'ok';
  overrides?: { input?: unknown };
}

export interface PreAttemptDecline {
  kind: 'waiting';
  status: 'waiting' | 'waiting_capacity';
  reason: string;
  details?: Record<string, unknown>;
}

export interface PreAttemptFailure {
  kind: 'failed';
  error: WorkflowRunError;
  stopReason?: WorkflowStopReason;
}

export interface AttemptContext {
  session: WorkflowExecutionSession;
  node: WorkflowNode;
  graph: CompiledWorkflowGraph;
  scopePrefix: string;
  pathKey: string;
  step: WorkflowStepRecord;
  attempt: WorkflowAttemptRecord;
  input: unknown;
  expressionContext: WorkflowExpressionContext;
  hasErrorEdge: boolean;
  /** Original computed input (not overridden). */
  computedInput: unknown;
  patchAttempt(patch: WorkflowAttemptPatch): Promise<void>;
  patchStep(patch: WorkflowStepPatch): Promise<void>;
  updateRun(patch: WorkflowRunPatch): Promise<WorkflowRunRecord>;
  record(type: WorkflowEventType, payload: unknown): Promise<void>;
  nowMs(): number;
  nowIso(): string;
  newId(): string;
}

export interface RunBlockedOutcome {
  kind: 'blocked';
  code: WorkflowErrorCode;
  message: string;
  stopReason: WorkflowStopReason;
  details: Record<string, unknown>;
  policy: 'ask' | 'error' | 'close';
  error: WorkflowRunError;
}

export type LeafStepResult =
  | { kind: 'ok'; output: unknown; step: WorkflowStepRecord }
  | { kind: 'skipped'; output?: unknown; step: WorkflowStepRecord }
  | {
      kind: 'failed';
      error: WorkflowRunError;
      handle: 'error' | 'fail';
      step: WorkflowStepRecord;
    }
  | { kind: 'cancelled'; error?: WorkflowRunError; step: WorkflowStepRecord }
  | { kind: 'indeterminate'; error: WorkflowRunError; step: WorkflowStepRecord }
  | { kind: 'pending'; stepStatus: string }
  | RunBlockedOutcome;
