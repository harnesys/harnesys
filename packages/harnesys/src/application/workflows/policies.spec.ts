import { describe, expect, test } from 'bun:test';
import type { WorkflowNode, WorkflowRunError } from '@harnesys/contracts';
import {
  createWorkflowRunError,
  defaultFailureErrorCode,
  effectiveStepTimeoutMs,
  isIndeterminateStepError,
  isTimeoutErrorCode,
  isWorkflowEffectNode,
  mapRunOutcome,
  resolveRetryPolicy,
  resolveStepFailure,
  retryDelayMs,
  shouldRetryFailure,
  stopReasonForErrorCode,
} from './index.ts';

function nodeOf(input: Record<string, unknown>): WorkflowNode {
  return { id: 'n', ...input } as WorkflowNode;
}

const scriptNode = nodeOf({ type: 'script', command: 'echo hi', timeoutS: 30 });
const agentNode = nodeOf({
  type: 'agent',
  prompt: 'x',
  agentId: '11111111-1111-4111-8111-111111111111',
});
const transformNode = nodeOf({ type: 'transform', code: 'return 1' });
const branchNode = nodeOf({ type: 'branch', cases: [{ id: 'yes', when: 'true' }] });

describe('retry and timeout policies', () => {
  test('resolves retry policy defaults and clamps attempts', () => {
    expect(resolveRetryPolicy(transformNode)).toEqual({
      maxAttempts: 1,
      backoffMs: 0,
      backoffMultiplier: 1,
      maxBackoffMs: 3_600_000,
      retryOn: ['failed', 'timeout', 'stalled', 'invalid-output'],
    });
    const policy = resolveRetryPolicy(
      nodeOf({
        type: 'transform',
        code: 'return 1',
        retry: {
          maxAttempts: 100,
          backoffMs: 100,
          backoffMultiplier: 2,
          maxBackoffMs: 500,
          retryOn: ['timeout', 'stalled'],
        },
      }),
    );
    expect(policy.maxAttempts).toBe(20);
    expect(policy.retryOn).toEqual(['timeout', 'stalled']);
  });

  test('decides retry eligibility and computes capped backoff', () => {
    const policy = resolveRetryPolicy(
      nodeOf({
        type: 'agent',
        prompt: 'x',
        agentId: '11111111-1111-4111-8111-111111111111',
        retry: {
          maxAttempts: 3,
          backoffMs: 100,
          backoffMultiplier: 2,
          maxBackoffMs: 500,
          retryOn: ['failed', 'timeout'],
        },
      }),
    );
    expect(shouldRetryFailure(policy, 1, 'failed')).toBe(true);
    expect(shouldRetryFailure(policy, 2, 'failed')).toBe(true);
    expect(shouldRetryFailure(policy, 3, 'failed')).toBe(false);
    expect(shouldRetryFailure(policy, 1, 'timeout')).toBe(true);
    expect(shouldRetryFailure(policy, 1, 'stalled')).toBe(false);
    expect(shouldRetryFailure(policy, 1, 'indeterminate')).toBe(false);
    expect(shouldRetryFailure(policy, 0, 'failed')).toBe(false);
    expect(retryDelayMs(policy, 1)).toBe(100);
    expect(retryDelayMs(policy, 2)).toBe(200);
    expect(retryDelayMs(policy, 3)).toBe(400);
    expect(retryDelayMs(policy, 4)).toBe(500);
    expect(retryDelayMs(resolveRetryPolicy(transformNode), 1)).toBe(0);
  });

  test('resolves effective step timeouts including script timeoutS and caps', () => {
    expect(effectiveStepTimeoutMs(scriptNode)).toBe(30_000);
    expect(effectiveStepTimeoutMs(agentNode)).toBeUndefined();
    expect(effectiveStepTimeoutMs(agentNode, { defaultTimeoutMs: 12_000 })).toBe(12_000);
    const withTimeout = nodeOf({
      type: 'agent',
      prompt: 'x',
      agentId: '11111111-1111-4111-8111-111111111111',
      timeoutMs: 5_000,
    });
    expect(effectiveStepTimeoutMs(withTimeout, { maxTimeoutMs: 2_000 })).toBe(2_000);
    expect(effectiveStepTimeoutMs(scriptNode, { maxTimeoutMs: 10_000 })).toBe(10_000);
  });
});

describe('failure mapping and resolution', () => {
  test('maps node types and failure kinds to workflow error codes', () => {
    expect(defaultFailureErrorCode('agent', 'stalled')).toBe('agent_stalled');
    expect(defaultFailureErrorCode('agent', 'invalid-output')).toBe('agent_invalid_output');
    expect(defaultFailureErrorCode('http', 'invalid-output')).toBe('http_invalid_output');
    expect(defaultFailureErrorCode('tool', 'invalid-output')).toBe('tool_invalid_output');
    expect(defaultFailureErrorCode('agent', 'failed')).toBe('agent_failed');
    expect(defaultFailureErrorCode('script', 'timeout')).toBe('script_timeout');
    expect(defaultFailureErrorCode('script', 'failed')).toBe('script_failed');
    expect(defaultFailureErrorCode('transform', 'timeout')).toBe('transform_timeout');
    expect(defaultFailureErrorCode('transform', 'failed')).toBe('transform_failed');
    expect(defaultFailureErrorCode('decision', 'timeout')).toBe('decision_timeout');
    expect(defaultFailureErrorCode('decision', 'failed')).toBe('decision_failed');
    expect(defaultFailureErrorCode('branch', 'failed')).toBe('branch_no_match');
    expect(defaultFailureErrorCode('agent', 'indeterminate')).toBe('indeterminate');
  });

  test('maps run errors and stop reasons to outcomes', () => {
    expect(stopReasonForErrorCode('deadline_exceeded')).toBe('deadline');
    expect(stopReasonForErrorCode('budget_max_cost')).toBe('budget-exhausted');
    expect(stopReasonForErrorCode('budget_max_steps')).toBe('budget-exhausted');
    expect(stopReasonForErrorCode('cancelled')).toBe('user-cancel');
    expect(stopReasonForErrorCode('subflow_failed')).toBe('subflow-error');
    expect(stopReasonForErrorCode('policy_denied')).toBe('policy-denied');
    expect(stopReasonForErrorCode('capacity_unavailable')).toBe('capacity-timeout');
    expect(stopReasonForErrorCode('internal_error')).toBe('step-error');
    expect(stopReasonForErrorCode('lab-fail-node')).toBe('step-error');

    expect(mapRunOutcome({ stopReason: 'user-cancel' })).toEqual({
      outcome: 'cancelled',
      status: 'cancelled',
    });
    expect(mapRunOutcome({ error: { code: 'cancelled' } })).toEqual({
      outcome: 'cancelled',
      status: 'cancelled',
    });
    expect(mapRunOutcome({ stopReason: 'deadline' })).toEqual({
      outcome: 'timeout',
      status: 'timeout',
    });
    expect(mapRunOutcome({ error: { code: 'script_timeout' } })).toEqual({
      outcome: 'timeout',
      status: 'timeout',
    });
    expect(mapRunOutcome({ error: { code: 'agent_failed' } })).toEqual({
      outcome: 'failed',
      status: 'failed',
    });
    expect(isTimeoutErrorCode('wait_timeout')).toBe(true);
    expect(isTimeoutErrorCode('agent_failed')).toBe(false);
    expect(isTimeoutErrorCode('lab-fail-node')).toBe(false);
    expect(mapRunOutcome({ error: { code: 'lab-fail-node' } })).toEqual({
      outcome: 'failed',
      status: 'failed',
    });
  });

  test('resolves retry, error-edge, fail and indeterminate paths', () => {
    const retrying = nodeOf({
      type: 'script',
      command: 'echo hi',
      timeoutS: 30,
      retry: { maxAttempts: 2, backoffMs: 50, backoffMultiplier: 1, retryOn: ['failed'] },
    });
    const error: WorkflowRunError = { code: 'script_failed', message: 'boom' };
    const retry = resolveStepFailure({
      node: retrying,
      failedAttempt: 1,
      failure: 'failed',
      error,
      hasErrorEdge: true,
      pathKey: 'root/script:run',
    });
    expect(retry).toEqual({
      action: 'retry',
      nextAttempt: 2,
      delayMs: 50,
      error: { ...error, pathKey: 'root/script:run' },
    });

    const routeError = resolveStepFailure({
      node: retrying,
      failedAttempt: 2,
      failure: 'failed',
      error,
      hasErrorEdge: true,
    });
    expect(routeError.action).toBe('error-edge');
    expect(routeError.error).toEqual(error);

    const explicitFail = nodeOf({
      type: 'script',
      command: 'echo hi',
      timeoutS: 30,
      onError: 'fail',
    });
    const failed = resolveStepFailure({
      node: explicitFail,
      failedAttempt: 1,
      failure: 'failed',
      error,
      hasErrorEdge: true,
    });
    expect(failed).toMatchObject({ action: 'fail', stopReason: 'step-error' });

    const deadline = resolveStepFailure({
      node: transformNode,
      failedAttempt: 1,
      failure: 'timeout',
      error: { code: 'deadline_exceeded', message: 'late' },
      hasErrorEdge: false,
    });
    expect(deadline).toMatchObject({ action: 'fail', stopReason: 'deadline' });

    const indeterminate = resolveStepFailure({
      node: agentNode,
      failedAttempt: 1,
      failure: 'indeterminate',
      error: { code: 'indeterminate', message: 'unknown' },
      hasErrorEdge: true,
    });
    expect(indeterminate).toEqual({
      action: 'indeterminate',
      error: { code: 'indeterminate', message: 'unknown' },
    });
  });

  test('identifies effect nodes and indeterminate step errors', () => {
    expect(isWorkflowEffectNode(agentNode)).toBe(true);
    expect(isWorkflowEffectNode(scriptNode)).toBe(true);
    expect(isWorkflowEffectNode(transformNode)).toBe(false);
    expect(isWorkflowEffectNode(branchNode)).toBe(false);
    expect(isIndeterminateStepError(agentNode, { code: 'indeterminate', message: 'x' })).toBe(true);
    expect(isIndeterminateStepError(transformNode, { code: 'indeterminate', message: 'x' })).toBe(
      false,
    );
    const created = createWorkflowRunError({
      code: 'agent_failed',
      message: 'failed',
      nodeId: 'n',
      details: { a: 1 },
    });
    expect(created).toEqual({
      code: 'agent_failed',
      message: 'failed',
      nodeId: 'n',
      details: { a: 1 },
    });
    expect(
      createWorkflowRunError({ code: 'lab-fail-node', message: 'custom', nodeId: 'n' }),
    ).toEqual({ code: 'lab-fail-node', message: 'custom', nodeId: 'n' });
  });
});
