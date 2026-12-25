import type { DomainException } from '@harnesys/brix';
import { WorkflowPackError } from 'harnesys';
import {
  WorkflowRunConfirmationRequiredException,
  WorkflowRunConflictException,
  WorkflowRunIllegalStateException,
  WorkflowRunNotFoundException,
  WorkflowRunValidationException,
} from '../../../../domain/workflow/run/workflow-run.errors.ts';
import { issuesOf, packError } from './org-workflows-pack.error-actions.ts';

function firstWarningCode(warnings: unknown): string | undefined {
  if (!Array.isArray(warnings)) {
    return undefined;
  }
  for (const entry of warnings) {
    if (typeof entry !== 'object' || entry === null) {
      continue;
    }
    const code = (entry as { code?: unknown }).code;
    if (typeof code === 'string') {
      return code;
    }
  }
  return undefined;
}

function preflightWarningCode(warningCode: string | undefined): string {
  if (warningCode === undefined) {
    return 'validation_error';
  }
  if (
    warningCode.startsWith('limit_') ||
    warningCode.startsWith('budget_') ||
    warningCode === 'deadline_exceeded'
  ) {
    return warningCode;
  }
  if (warningCode === 'workspace_source_missing') {
    return 'workspace_unavailable';
  }
  if (warningCode === 'agent_not_found') {
    return 'agent_not_found';
  }
  if (warningCode === 'foreach_items_exceed_max') {
    return 'limit_max_items';
  }
  return 'validation_error';
}

function preflightActionFor(code: string): string {
  if (code === 'validation_error') {
    return 'Fix the issues named in the preflight warnings, then retry workflow_run.';
  }
  if (code === 'workspace_unavailable' || code === 'agent_not_found') {
    return 'Fix the missing workspace source or agent reference named in the preflight warning (available ids are listed), then retry workflow_run.';
  }
  return 'Reduce the fan-out/concurrency/steps or raise the workflow budget/limits intentionally, then retry.';
}

function preflightErrorOf(
  message: string,
  details: Record<string, unknown>,
): WorkflowPackError | undefined {
  if (!message.includes('preflight failed')) {
    return undefined;
  }
  const mapped = preflightWarningCode(firstWarningCode(details.warnings));
  return packError({
    code: mapped,
    message,
    action: preflightActionFor(mapped),
    details,
  });
}

function versionNotPublishedErrorOf(
  message: string,
  code: string | undefined,
  details: Record<string, unknown>,
): WorkflowPackError | undefined {
  if (code !== 'version_not_published' && !message.includes('has no published version to run')) {
    return undefined;
  }
  return packError({
    code: 'version_not_published',
    message,
    action:
      'Call workflow_def action "publish" first, or pass the id of a published version in versionId.',
    details,
  });
}

function invalidInputErrorOf(
  message: string,
  details: Record<string, unknown>,
): WorkflowPackError | undefined {
  if (!message.includes('inputs do not match inputSchema')) {
    return undefined;
  }
  return packError({
    code: 'workflow_input_invalid',
    message,
    action:
      'Fix inputs to match the workflow inputSchema from workflow_def action "get", then retry.',
    details,
  });
}

function invalidDefinitionErrorOf(
  message: string,
  details: Record<string, unknown>,
): WorkflowPackError | undefined {
  if (!message.includes('workflow definition is invalid')) {
    return undefined;
  }
  const issues = issuesOf(details);
  return packError({
    code: 'workflow_validation_failed',
    message,
    action:
      'Fix the workflow spec (workflow_def action "validate"), publish a corrected version, then retry workflow_run.',
    details: issues === undefined ? details : { ...details, issues },
  });
}

function stepNotFoundErrorOf(
  message: string,
  details: Record<string, unknown>,
): WorkflowPackError | undefined {
  if (!message.includes('step not found')) {
    return undefined;
  }
  return packError({
    code: 'workflow_step_not_found',
    message,
    action:
      'Read workflow_run_admin action "status" steps[].pathKey and pass the exact stepPathKey.',
    details,
  });
}

function idempotencyRequiredErrorOf(
  message: string,
  details: Record<string, unknown>,
): WorkflowPackError | undefined {
  if (!message.includes('requires an explicit idempotencyKey')) {
    return undefined;
  }
  return packError({
    code: 'workflow_idempotency_required',
    message,
    action:
      'Pass idempotencyKey for retrying effectful/indeterminate steps or runs; effects are never auto-retried.',
    details,
  });
}

function staleStepErrorOf(
  message: string,
  details: Record<string, unknown>,
): WorkflowPackError | undefined {
  if (!message.includes('no longer exists in the active spec')) {
    return undefined;
  }
  return packError({
    code: 'workflow_conflict',
    message,
    action:
      'The active workflow spec changed; read workflow_run_admin action "status" and workflow_def action "get", then choose a current step.',
    details,
  });
}

function runValidationError(
  error: WorkflowRunValidationException,
  details: Record<string, unknown>,
): WorkflowPackError {
  const message = error.message;
  const code = typeof details.code === 'string' ? details.code : undefined;
  if (code === 'workflow_not_found') {
    return packError({
      code: 'workflow_not_found',
      message,
      action: 'Call workflow_def action "list" for the exact workflow ids.',
      details,
    });
  }
  return (
    versionNotPublishedErrorOf(message, code, details) ??
    invalidInputErrorOf(message, details) ??
    preflightErrorOf(message, details) ??
    invalidDefinitionErrorOf(message, details) ??
    stepNotFoundErrorOf(message, details) ??
    idempotencyRequiredErrorOf(message, details) ??
    staleStepErrorOf(message, details) ??
    packError({
      code: 'workflow_input_invalid',
      message,
      action: 'Fix the request or current state described in the error and retry.',
      details,
    })
  );
}

function runConflictError(
  error: WorkflowRunConflictException,
  details: Record<string, unknown>,
): WorkflowPackError {
  if (
    details.code === 'idempotency_conflict' ||
    details.reason === 'idempotency_conflict' ||
    error.message.includes('idempotency key')
  ) {
    return packError({
      code: 'idempotency_conflict',
      message: error.message,
      action:
        'Use a unique idempotencyKey per workflow definition, or retry with the same workflowId/versionId (or omit versionId).',
      details,
    });
  }
  if (
    error.message.includes('cannot restart') ||
    error.message.includes('completed steps cannot be retried') ||
    /step .* is /.test(error.message)
  ) {
    return packError({
      code: 'workflow_step_not_retryable',
      message: error.message,
      action:
        'Retry only failed, indeterminate or cancelled steps. Pass restart=true only to restart an active attempt of a non-terminal run; completed steps and finished runs cannot be restarted.',
      details,
    });
  }
  if (error.message.includes('only failed, cancelled or timeout runs can be retried')) {
    return packError({
      code: 'workflow_invalid_state',
      message: error.message,
      action:
        'Read workflow_run_admin action "status"; retry the run only when it is failed, cancelled or timeout, or retry a specific failed step.',
      details,
    });
  }
  return packError({
    code: 'workflow_conflict',
    message: error.message,
    action: 'Read workflow_run_admin action "status" and retry the action.',
    details,
  });
}

export function runDomainErrorOf(
  error: DomainException,
  details: Record<string, unknown>,
): WorkflowPackError | undefined {
  if (error instanceof WorkflowRunNotFoundException) {
    return packError({
      code: 'workflow_run_not_found',
      message: error.message,
      action:
        'Use the runId returned by workflow_run; read workflow_run_admin action "status" to confirm the run id.',
      details,
    });
  }
  if (error instanceof WorkflowRunIllegalStateException) {
    return packError({
      code: 'workflow_invalid_state',
      message: error.message,
      action:
        'Read workflow_run_admin action "status" first and choose an action that matches the current run status: pause/resume on non-terminal runs; stop/cancel/soft-stop on active runs; retry only failed, cancelled or timeout runs.',
      details,
    });
  }
  if (error instanceof WorkflowRunConflictException) {
    return runConflictError(error, details);
  }
  if (error instanceof WorkflowRunConfirmationRequiredException) {
    return packError({
      code: 'confirmation_required',
      message: error.message,
      action:
        'Show details (steps, agentCalls, scripts, warnings) to the user, ask for explicit confirmation, then retry workflow_run with confirm: true (keep the same idempotencyKey). Never pass confirm: true without user confirmation.',
      details,
    });
  }
  if (error instanceof WorkflowRunValidationException) {
    return runValidationError(error, details);
  }
  return undefined;
}
