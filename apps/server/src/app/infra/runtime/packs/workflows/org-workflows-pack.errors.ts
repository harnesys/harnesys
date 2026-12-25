import { DomainException } from '@harnesys/brix';
import { WorkflowPackError } from 'harnesys';
import {
  lookupDomainErrorOf,
  validationDomainErrorOf,
  workflowConflictErrorOf,
} from './org-workflows-pack.definition-errors.ts';
import { detailsOf, packError, reasonOf } from './org-workflows-pack.error-actions.ts';
import { runDomainErrorOf } from './org-workflows-pack.run-errors.ts';

export { withIssueActions } from './org-workflows-pack.error-actions.ts';

const INTERNAL_ACTION =
  'Report the failure; retry only if the message clearly describes a transient condition.';

function entityNotFoundError(
  error: DomainException,
  details: Record<string, unknown>,
): WorkflowPackError {
  const hasRunId = typeof details.runId === 'string';
  return packError({
    code: hasRunId ? 'workflow_run_not_found' : 'workflow_not_found',
    message: error.message,
    action: hasRunId
      ? 'Use the runId returned by workflow_run; read workflow_run_admin action "status" to confirm the run id.'
      : 'Call workflow_def action "list" for the exact workflow ids.',
    details,
  });
}

function genericDomainError(
  error: DomainException,
  details: Record<string, unknown>,
): WorkflowPackError {
  if (error.status === 403 || error.errorCode === 'FORBIDDEN') {
    return packError({
      code: 'policy_denied',
      message: error.message,
      action: 'Report the permission/policy denial; do not retry the identical call.',
      details,
    });
  }
  if (error.errorCode === 'VALIDATION_ERROR') {
    return packError({
      code: 'workflow_input_invalid',
      message: error.message,
      action: 'Fix the request fields described in the error and retry.',
      details,
    });
  }
  if (error.errorCode === 'CONFLICT') {
    return packError({
      code: 'workflow_conflict',
      message: error.message,
      action:
        'Re-read workflow_def action "get" or workflow_run_admin action "status", then retry.',
      details,
    });
  }
  if (error.errorCode === 'ENTITY_NOT_FOUND') {
    return entityNotFoundError(error, details);
  }
  return packError({
    code: 'internal_error',
    message: error.message,
    action: INTERNAL_ACTION,
    details,
  });
}

function domainErrorToPackError(
  error: DomainException,
  details: Record<string, unknown>,
): WorkflowPackError {
  const reason = reasonOf(details);
  return (
    lookupDomainErrorOf(error, details, reason) ??
    validationDomainErrorOf(error, details, reason) ??
    workflowConflictErrorOf(error, details) ??
    runDomainErrorOf(error, details) ??
    genericDomainError(error, details)
  );
}

export function toWorkflowPackError(error: unknown): WorkflowPackError {
  if (error instanceof WorkflowPackError) {
    return error;
  }
  if (!(error instanceof DomainException)) {
    return packError({
      code: 'internal_error',
      message: error instanceof Error ? error.message : String(error),
      action: INTERNAL_ACTION,
    });
  }
  return domainErrorToPackError(error, detailsOf(error));
}

export async function runWithWorkflowPackErrors<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw toWorkflowPackError(error);
  }
}
