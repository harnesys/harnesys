import {
  WORKFLOW_MAX_BACKOFF_MS,
  WORKFLOW_RETRY_MAX_ATTEMPTS,
  type WorkflowErrorCode,
  type WorkflowNode,
  type WorkflowNodeType,
  type WorkflowOutcome,
  type WorkflowPathKey,
  type WorkflowRetry,
  type WorkflowRunError,
  type WorkflowRunErrorCode,
  type WorkflowStopReason,
} from '@harnesys/contracts';
import { isWorkflowEffectNode, WORKFLOW_RETRY_DEFAULT_ON } from './types.ts';

export type WorkflowRetryableFailureKind = 'failed' | 'timeout' | 'stalled' | 'invalid-output';
export type WorkflowFailureKind = WorkflowRetryableFailureKind | 'indeterminate';

export interface ResolvedRetryPolicy {
  maxAttempts: number;
  backoffMs: number;
  backoffMultiplier: number;
  maxBackoffMs: number;
  retryOn: readonly WorkflowRetryableFailureKind[];
}

export interface EffectiveTimeoutOptions {
  defaultTimeoutMs?: number;
  maxTimeoutMs?: number;
}

export function resolveRetryPolicy(node: Pick<WorkflowNode, 'retry'>): ResolvedRetryPolicy {
  const retry: WorkflowRetry | undefined = node.retry;
  const maxAttempts = Math.min(retry?.maxAttempts ?? 1, WORKFLOW_RETRY_MAX_ATTEMPTS);
  const policy: ResolvedRetryPolicy = {
    maxAttempts: Math.max(1, maxAttempts),
    backoffMs: retry?.backoffMs ?? 0,
    backoffMultiplier: retry?.backoffMultiplier ?? 1,
    maxBackoffMs: retry?.maxBackoffMs ?? WORKFLOW_MAX_BACKOFF_MS,
    retryOn: retry?.retryOn ?? WORKFLOW_RETRY_DEFAULT_ON,
  };
  return policy;
}

export function shouldRetryFailure(
  policy: ResolvedRetryPolicy,
  failedAttempt: number,
  kind: WorkflowFailureKind,
): boolean {
  if (kind === 'indeterminate') {
    return false;
  }
  if (!Number.isInteger(failedAttempt) || failedAttempt < 1) {
    return false;
  }
  if (failedAttempt >= policy.maxAttempts) {
    return false;
  }
  return policy.retryOn.includes(kind);
}

export function retryDelayMs(policy: ResolvedRetryPolicy, failedAttempt: number): number {
  if (policy.backoffMs <= 0) {
    return 0;
  }
  const exponent = Math.max(0, Math.floor(failedAttempt) - 1);
  const raw = policy.backoffMs * policy.backoffMultiplier ** exponent;
  if (!Number.isFinite(raw)) {
    return policy.maxBackoffMs;
  }
  return Math.max(0, Math.min(policy.maxBackoffMs, Math.round(raw)));
}

export function effectiveStepTimeoutMs(
  node: WorkflowNode,
  options?: EffectiveTimeoutOptions,
): number | undefined {
  let timeout = node.timeoutMs;
  if (timeout === undefined && node.type === 'script') {
    timeout = node.timeoutS * 1000;
  }
  if (timeout === undefined) {
    timeout = options?.defaultTimeoutMs;
  }
  if (timeout === undefined) {
    return undefined;
  }
  if (options?.maxTimeoutMs !== undefined) {
    return Math.min(timeout, options.maxTimeoutMs);
  }
  return timeout;
}

export function createWorkflowRunError(input: {
  code: WorkflowRunErrorCode;
  message: string;
  nodeId?: string;
  pathKey?: WorkflowPathKey;
  details?: unknown;
}): WorkflowRunError {
  const error: WorkflowRunError = { code: input.code, message: input.message };
  if (input.nodeId !== undefined) {
    error.nodeId = input.nodeId;
  }
  if (input.pathKey !== undefined) {
    error.pathKey = input.pathKey;
  }
  if (input.details !== undefined) {
    error.details = input.details;
  }
  return error;
}

export function defaultFailureErrorCode(
  nodeType: WorkflowNodeType,
  kind: WorkflowFailureKind,
): WorkflowErrorCode {
  if (kind === 'indeterminate') {
    return 'indeterminate';
  }
  switch (nodeType) {
    case 'agent':
      if (kind === 'stalled') {
        return 'agent_stalled';
      }
      if (kind === 'invalid-output') {
        return 'agent_invalid_output';
      }
      return 'agent_failed';
    case 'script':
      return kind === 'timeout' ? 'script_timeout' : 'script_failed';
    case 'transform':
      return kind === 'timeout' ? 'transform_timeout' : 'transform_failed';
    case 'decision':
      return kind === 'timeout' ? 'decision_timeout' : 'decision_failed';
    case 'llm':
      if (kind === 'timeout') {
        return 'llm_timeout';
      }
      return kind === 'invalid-output' ? 'llm_invalid_output' : 'llm_failed';
    case 'human':
      return 'human_timeout';
    case 'wait':
      return 'wait_timeout';
    case 'subflow':
      return 'subflow_failed';
    case 'http':
      if (kind === 'timeout') {
        return 'http_timeout';
      }
      return kind === 'invalid-output' ? 'http_invalid_output' : 'http_failed';
    case 'tool':
      if (kind === 'timeout') {
        return 'tool_timeout';
      }
      return kind === 'invalid-output' ? 'tool_invalid_output' : 'tool_failed';
    case 'issueOp':
      return 'issue_op_failed';
    case 'notify':
      return 'notify_failed';
    case 'branch':
      return 'branch_no_match';
    default:
      return 'internal_error';
  }
}

export function stopReasonForErrorCode(code: WorkflowRunErrorCode): WorkflowStopReason {
  switch (code) {
    case 'deadline_exceeded':
      return 'deadline';
    case 'budget_max_cost':
    case 'budget_max_tokens':
    case 'budget_max_steps':
      return 'budget-exhausted';
    case 'cancelled':
      return 'user-cancel';
    case 'subflow_failed':
    case 'subflow_depth_exceeded':
      return 'subflow-error';
    case 'policy_denied':
      return 'policy-denied';
    case 'capacity_unavailable':
      return 'capacity-timeout';
    case 'vault_secret_missing':
      return 'step-error';
    default:
      return 'step-error';
  }
}

export interface StepFailureResolverInput {
  node: WorkflowNode;
  failedAttempt: number;
  failure: WorkflowFailureKind;
  error: WorkflowRunError;
  hasErrorEdge: boolean;
  pathKey?: WorkflowPathKey;
  retryPolicy?: ResolvedRetryPolicy;
}

export type StepFailureResolution =
  | { action: 'retry'; nextAttempt: number; delayMs: number; error: WorkflowRunError }
  | { action: 'indeterminate'; error: WorkflowRunError }
  | { action: 'error-edge'; handle: 'error'; error: WorkflowRunError }
  | { action: 'fail'; stopReason: WorkflowStopReason; error: WorkflowRunError };

function withPathKey(error: WorkflowRunError, pathKey?: WorkflowPathKey): WorkflowRunError {
  if (pathKey === undefined || error.pathKey !== undefined) {
    return error;
  }
  return { ...error, pathKey };
}

export function resolveStepFailure(input: StepFailureResolverInput): StepFailureResolution {
  const error = withPathKey(input.error, input.pathKey);
  if (input.failure === 'indeterminate') {
    return { action: 'indeterminate', error };
  }
  const policy = input.retryPolicy ?? resolveRetryPolicy(input.node);
  if (shouldRetryFailure(policy, input.failedAttempt, input.failure)) {
    return {
      action: 'retry',
      nextAttempt: input.failedAttempt + 1,
      delayMs: retryDelayMs(policy, input.failedAttempt),
      error,
    };
  }
  if (input.hasErrorEdge && input.node.onError !== 'fail') {
    return { action: 'error-edge', handle: 'error', error };
  }
  return {
    action: 'fail',
    stopReason: stopReasonForErrorCode(error.code),
    error,
  };
}

const TIMEOUT_ERROR_CODES: ReadonlySet<string> = new Set([
  'script_timeout',
  'transform_timeout',
  'decision_timeout',
  'llm_timeout',
  'http_timeout',
  'tool_timeout',
  'human_timeout',
  'wait_timeout',
  'deadline_exceeded',
]);

export function isTimeoutErrorCode(code: WorkflowRunErrorCode): boolean {
  return TIMEOUT_ERROR_CODES.has(code);
}

export interface RunOutcomeMapping {
  outcome: WorkflowOutcome;
  status: 'failed' | 'cancelled' | 'timeout';
}

export function mapRunOutcome(input: {
  error?: Pick<WorkflowRunError, 'code'> | null;
  stopReason?: WorkflowStopReason | null;
}): RunOutcomeMapping {
  const code = input.error?.code;
  const stopReason = input.stopReason ?? null;
  if (
    code === 'cancelled' ||
    stopReason === 'user-cancel' ||
    stopReason === 'user-stop' ||
    stopReason === 'parent-cancelled'
  ) {
    return { outcome: 'cancelled', status: 'cancelled' };
  }
  if (
    stopReason === 'deadline' ||
    stopReason === 'capacity-timeout' ||
    (code !== undefined && isTimeoutErrorCode(code))
  ) {
    return { outcome: 'timeout', status: 'timeout' };
  }
  return { outcome: 'failed', status: 'failed' };
}

export function isIndeterminateStepError(node: WorkflowNode, error: WorkflowRunError): boolean {
  return error.code === 'indeterminate' && isWorkflowEffectNode(node);
}
