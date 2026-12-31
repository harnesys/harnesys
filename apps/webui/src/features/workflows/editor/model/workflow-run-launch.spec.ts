import { describe, expect, test } from 'bun:test';
import {
  buildWorkflowStartBody,
  classifyWorkflowStartError,
  WORKFLOW_RUN_CONFIRM_REQUIRED_MESSAGE,
  workflowRunRequiresConfirmation,
} from './workflow-run-launch';

const WORKFLOW_ID = '11111111-1111-4111-8111-111111111111';
const VERSION_ID = '22222222-2222-4222-8222-222222222222';

function apiError(
  status: number,
  message: string,
  body?: unknown,
): Error & {
  status: number;
  body?: unknown;
} {
  const error = new Error(message) as Error & { status: number; body?: unknown };
  error.status = status;
  error.body = body;
  return error;
}

describe('workflow run confirmation', () => {
  test('requires confirmation by default until preflight explicitly says otherwise', () => {
    expect(workflowRunRequiresConfirmation(undefined)).toBe(true);
    expect(workflowRunRequiresConfirmation({ confirmationRequired: true })).toBe(true);
    expect(workflowRunRequiresConfirmation({ confirmationRequired: false })).toBe(false);
    expect(workflowRunRequiresConfirmation({ confirmationRequired: false }, true)).toBe(true);
  });

  test('does not build a start request before explicit confirmation', () => {
    const decision = buildWorkflowStartBody({
      workflowId: WORKFLOW_ID,
      inputs: { target: 'src' },
      confirmed: false,
      requiresConfirmation: true,
    });
    expect(decision).toEqual({
      ok: false,
      error: WORKFLOW_RUN_CONFIRM_REQUIRED_MESSAGE,
    });
  });

  test('attaches confirm: true and the idempotency key after explicit confirmation', () => {
    const decision = buildWorkflowStartBody({
      workflowId: WORKFLOW_ID,
      versionId: VERSION_ID,
      inputs: { target: 'src' },
      confirmed: true,
      requiresConfirmation: true,
      idempotencyKey: 'ui-attempt-1',
    });
    expect(decision.ok).toBe(true);
    if (!decision.ok) {
      return;
    }
    expect(decision.body).toEqual({
      workflowId: WORKFLOW_ID,
      versionId: VERSION_ID,
      inputs: { target: 'src' },
      origin: 'ui',
      idempotencyKey: 'ui-attempt-1',
      confirm: true,
    });
  });

  test('omits idempotencyKey when none was generated for the attempt', () => {
    const decision = buildWorkflowStartBody({
      workflowId: WORKFLOW_ID,
      inputs: {},
      confirmed: true,
      requiresConfirmation: true,
    });
    expect(decision.ok).toBe(true);
    if (!decision.ok) {
      return;
    }
    expect('idempotencyKey' in decision.body).toBe(false);
  });

  test('omits confirm when the server preflight does not require confirmation', () => {
    const unconfirmed = buildWorkflowStartBody({
      workflowId: WORKFLOW_ID,
      inputs: {},
      confirmed: false,
      requiresConfirmation: false,
    });
    expect(unconfirmed.ok).toBe(true);
    if (!unconfirmed.ok) {
      return;
    }
    expect(unconfirmed.body).toEqual({
      workflowId: WORKFLOW_ID,
      inputs: {},
      origin: 'ui',
    });
    expect('confirm' in unconfirmed.body).toBe(false);

    const staleChecked = buildWorkflowStartBody({
      workflowId: WORKFLOW_ID,
      inputs: {},
      confirmed: true,
      requiresConfirmation: false,
    });
    expect(staleChecked.ok).toBe(true);
    if (!staleChecked.ok) {
      return;
    }
    expect('confirm' in staleChecked.body).toBe(false);
  });
});

describe('workflow start error classification', () => {
  test('maps 409 confirmation_required to a re-confirmation prompt', () => {
    const info = classifyWorkflowStartError(
      apiError(409, 'workflow requires explicit confirmation before starting a run', {
        errorCode: 'confirmation_required',
        details: { code: 'confirmation_required', confirmationRequired: true },
      }),
    );
    expect(info.kind).toBe('confirmation_required');
    expect(info.status).toBe(409);
    expect(info.requiresReconfirmation).toBe(true);
    expect(info.description).toContain('confirm');
  });

  test('maps 403 policy_denied to a clear disabled-workflows message', () => {
    const info = classifyWorkflowStartError(
      apiError(403, 'workflows are disabled for organization org-1', {
        errorCode: 'policy_denied',
        details: { code: 'policy_denied', setting: 'workflowsEnabled' },
      }),
    );
    expect(info.kind).toBe('policy_denied');
    expect(info.status).toBe(403);
    expect(info.requiresReconfirmation).toBe(false);
    expect(info.title).toContain('disabled');
    expect(info.description).toContain('Workflow runs are disabled');
  });

  test('keeps generic 403, validation, conflict and unknown errors distinct', () => {
    const forbidden = classifyWorkflowStartError(
      apiError(403, 'Forbidden', { errorCode: 'FORBIDDEN' }),
    );
    expect(forbidden.kind).toBe('forbidden');
    expect(forbidden.title).toBe('Not allowed');

    const validation = classifyWorkflowStartError(
      apiError(400, 'workflow inputs do not match inputSchema', {
        errorCode: 'VALIDATION_ERROR',
        details: { code: 'validation_error' },
      }),
    );
    expect(validation.kind).toBe('validation');
    expect(validation.title).toBe('Run rejected');

    const conflict = classifyWorkflowStartError(
      apiError(409, 'run changed', { errorCode: 'CONFLICT' }),
    );
    expect(conflict.kind).toBe('conflict');
    expect(conflict.requiresReconfirmation).toBe(false);

    const unknown = classifyWorkflowStartError('boom');
    expect(unknown.kind).toBe('other');
    expect(unknown.status).toBeNull();
    expect(unknown.description).toBe('Could not start workflow run');
  });
});
