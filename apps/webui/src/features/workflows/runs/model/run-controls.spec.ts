import { describe, expect, test } from 'bun:test';
import {
  buildControlBody,
  buildRetryRunBody,
  buildStepRetryBody,
  canAmendRun,
  classifyRunActionError,
  controlDescriptorFor,
  errorCodeOf,
  isConfirmationRequiredError,
  isPolicyDeniedError,
  makeIdempotencyKey,
  retryRunAvailability,
  runControlDescriptors,
  stepActionsAvailability,
} from './run-controls';
import { makeRun, makeStep } from './run-test-fixtures';

describe('run controls availability', () => {
  test('pause/resume/stop availability follows run status', () => {
    const running = runControlDescriptors(makeRun({ status: 'running' }));
    expect(running.find((descriptor) => descriptor.action === 'pause')?.enabled).toBe(true);
    expect(running.find((descriptor) => descriptor.action === 'resume')?.enabled).toBe(false);
    expect(running.find((descriptor) => descriptor.action === 'stop')?.enabled).toBe(true);
    expect(running.find((descriptor) => descriptor.action === 'stop')?.requiresConfirm).toBe(true);
    expect(running.find((descriptor) => descriptor.action === 'cancel')?.destructive).toBe(true);

    expect(running.find((descriptor) => descriptor.action === 'soft-stop')?.enabled).toBe(true);
    expect(running.find((descriptor) => descriptor.action === 'soft-stop')?.requiresConfirm).toBe(
      false,
    );
    expect(
      running.find((descriptor) => descriptor.action === 'soft-stop')?.confirmTitle,
    ).toBeUndefined();

    for (const status of ['queued', 'waiting', 'waiting_capacity', 'paused'] as const) {
      expect(
        runControlDescriptors(makeRun({ status })).find(
          (descriptor) => descriptor.action === 'soft-stop',
        )?.enabled,
      ).toBe(false);
    }

    const paused = runControlDescriptors(makeRun({ status: 'paused' }));
    expect(paused.find((descriptor) => descriptor.action === 'pause')?.enabled).toBe(false);
    expect(paused.find((descriptor) => descriptor.action === 'resume')?.enabled).toBe(true);
    expect(paused.find((descriptor) => descriptor.action === 'soft-stop')?.enabled).toBe(false);

    const terminal = runControlDescriptors(makeRun({ status: 'completed' }));
    expect(terminal.every((descriptor) => !descriptor.enabled)).toBe(true);
    expect(controlDescriptorFor(makeRun({ status: 'failed' }), 'pause')?.enabled).toBe(false);
  });

  test('builds control and retry bodies without empty optional fields', () => {
    expect(buildControlBody('pause')).toEqual({ action: 'pause' });
    expect(buildControlBody('stop', '  operator stop ')).toEqual({
      action: 'stop',
      reason: 'operator stop',
    });
    expect(buildStepRetryBody('retry')).toEqual({});
    expect(buildStepRetryBody('restart', { reason: 'stuck' })).toEqual({
      restart: true,
      reason: 'stuck',
    });
    expect(
      buildStepRetryBody('retry-with-input', {
        input: { prompt: 'new' },
        idempotencyKey: 'key-1',
      }),
    ).toEqual({ input: { prompt: 'new' }, idempotencyKey: 'key-1' });
    expect(buildRetryRunBody({ reason: ' ' })).toEqual({});
    expect(buildRetryRunBody({ stepPathKey: 'root/agent:work', input: { a: 1 } })).toEqual({
      stepPathKey: 'root/agent:work',
      input: { a: 1 },
    });
  });

  test('step actions depend on step status and node type', () => {
    const failed = stepActionsAvailability(makeStep({ status: 'failed' }), 'agent');
    expect(failed.retry.enabled).toBe(true);
    expect(failed.restart.enabled).toBe(false);
    expect(failed.retryWithInput.enabled).toBe(true);

    const runningAgent = stepActionsAvailability(makeStep({ status: 'running' }), 'agent');
    expect(runningAgent.retry.enabled).toBe(false);
    expect(runningAgent.restart.enabled).toBe(true);
    expect(runningAgent.restart.requiresConfirm).toBe(true);
    expect(runningAgent.retryWithInput.enabled).toBe(false);

    const runningNote = stepActionsAvailability(makeStep({ status: 'running' }), 'note');
    expect(runningNote.restart.enabled).toBe(false);

    const missing = stepActionsAvailability(null, 'agent');
    expect(missing.retry.enabled).toBe(false);
    expect(missing.restart.enabled).toBe(false);
  });

  test('retry whole run only for failed terminal runs and amendment only before settlement', () => {
    expect(retryRunAvailability(makeRun({ status: 'failed' })).enabled).toBe(true);
    expect(retryRunAvailability(makeRun({ status: 'cancelled' })).enabled).toBe(true);
    expect(retryRunAvailability(makeRun({ status: 'running' })).enabled).toBe(false);
    expect(retryRunAvailability(makeRun({ status: 'completed' })).enabled).toBe(false);

    expect(canAmendRun(makeRun({ status: 'running' })).enabled).toBe(true);
    expect(canAmendRun(makeRun({ status: 'paused' })).enabled).toBe(true);
    expect(canAmendRun(makeRun({ status: 'completed' })).enabled).toBe(false);
  });

  test('idempotency keys are bounded and deterministic for injected inputs', () => {
    const key = makeIdempotencyKey('step', 1234, 0.5);
    expect(key).toBe(makeIdempotencyKey('step', 1234, 0.5));
    expect(key.startsWith('ui-step-')).toBe(true);
    expect(key.length).toBeLessThanOrEqual(200);
    expect(makeIdempotencyKey('x'.repeat(300), 1, 0.9).length).toBeLessThanOrEqual(200);
  });
});

describe('run action error classification', () => {
  test('maps 403/404/409/validation to structured toast info', () => {
    const forbidden = classifyRunActionError({ status: 403, message: 'Forbidden' });
    expect(forbidden.kind).toBe('forbidden');
    expect(forbidden.title).toBe('Not allowed');
    expect(forbidden.description.length).toBeGreaterThan(0);

    const notFound = classifyRunActionError({ status: 404, message: 'Run vanished' });
    expect(notFound).toMatchObject({
      kind: 'not_found',
      title: 'Not found',
      description: 'Run vanished',
    });

    const conflict = classifyRunActionError({ status: 409, message: 'Already settled' });
    expect(conflict).toMatchObject({
      kind: 'conflict',
      title: 'Conflict',
      description: 'Already settled',
    });

    const invalid = classifyRunActionError({ status: 422, message: 'Bad input' });
    expect(invalid.kind).toBe('validation');

    const network = classifyRunActionError(new Error('offline'));
    expect(network).toMatchObject({ kind: 'other', status: null, title: 'Action failed' });
  });

  test('classifies workflow policy_denied and confirmation_required error codes', () => {
    const policyDenied = {
      status: 403,
      message: 'Workflow runs are disabled for this org',
      body: { errorCode: 'policy_denied' },
    };
    expect(errorCodeOf(policyDenied)).toBe('policy_denied');
    expect(isPolicyDeniedError(policyDenied)).toBe(true);
    expect(classifyRunActionError(policyDenied)).toMatchObject({
      kind: 'policy_denied',
      title: 'Policy denied',
      description: 'Workflow runs are disabled for this org',
    });

    const confirmation = {
      status: 409,
      message: 'Run requires confirmation',
      body: { errorCode: 'confirmation_required' },
    };
    expect(isConfirmationRequiredError(confirmation)).toBe(true);
    expect(classifyRunActionError(confirmation)).toMatchObject({
      kind: 'confirmation_required',
      title: 'Confirmation required',
      description: 'Run requires confirmation',
    });

    const genericConflict = classifyRunActionError({ status: 409, message: 'Already settled' });
    expect(genericConflict.kind).toBe('conflict');
  });
});
