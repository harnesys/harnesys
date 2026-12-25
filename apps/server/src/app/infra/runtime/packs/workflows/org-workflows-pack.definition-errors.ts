import type { DomainException } from '@harnesys/brix';
import { WorkflowPackError } from 'harnesys';
import {
  WorkflowConflict,
  WorkflowNotFound,
  WorkflowTemplateNotFound,
  WorkflowValidation,
  WorkflowVersionNotFound,
} from '../../../../domain/workflow/definition/workflow-definition.error.ts';
import { issuesOf, packError, reasonOf } from './org-workflows-pack.error-actions.ts';

function validationError(
  error: WorkflowValidation,
  details: Record<string, unknown>,
): WorkflowPackError {
  const reason = reasonOf(details);
  const issues = issuesOf(details);
  if (reason === 'slug_invalid') {
    return new WorkflowPackError({
      code: 'workflow_input_invalid',
      message: error.message,
      action:
        'Use a lowercase slug matching ^[a-z0-9][a-z0-9-]{0,63}$ (or omit slug to derive it from the name).',
      details,
    });
  }
  if (
    reason === 'export_document_invalid' ||
    reason === 'version_definition_mismatch' ||
    reason === 'duplicate_version_number'
  ) {
    return new WorkflowPackError({
      code: 'workflow_import_invalid',
      message: error.message,
      action:
        'Fix the exported document (format harnesys.workflow v1, matching definitionId, unique version numbers) and retry workflow_def action "import".',
      ...(issues === undefined ? {} : { details: { ...details, issues } }),
    });
  }
  return new WorkflowPackError({
    code: 'workflow_validation_failed',
    message: error.message,
    action:
      'Fix every issue in issues[] (each carries path, code, message and an action), then call workflow_def action "validate" again before saving or publishing.',
    ...(issues === undefined ? { details } : { details: { ...details, issues } }),
  });
}

function conflictError(
  error: WorkflowConflict,
  details: Record<string, unknown>,
): WorkflowPackError {
  const reason = reasonOf(details);
  switch (reason) {
    case 'slug_conflict':
    case 'slug_exhausted':
      return new WorkflowPackError({
        code: 'workflow_slug_taken',
        message: error.message,
        action:
          'Call workflow_def action "list" and choose another slug or name (for workflow_def action "import", pass overwrite=true to replace the existing definition).',
        details,
      });
    case 'workflow_not_found':
      return new WorkflowPackError({
        code: 'workflow_not_found',
        message: error.message,
        action: 'Call workflow_def action "list" for the exact workflow ids.',
        details,
      });
    case 'version_conflict':
    case 'version_already_published':
    case 'published_version_immutable':
      return new WorkflowPackError({
        code: 'workflow_version_conflict',
        message: error.message,
        action:
          'Published versions are immutable; re-read workflow_def action "get", reapply the edit to the draft, then publish a new version.',
        details,
      });
    case 'no_draft_version':
      return new WorkflowPackError({
        code: 'no_draft_version',
        message: error.message,
        action:
          'Call workflow_def action "get" to confirm the current draft; pass spec to workflow_def action "publish" or update the draft first.',
        details,
      });
    case 'workflow_has_no_versions':
      return new WorkflowPackError({
        code: 'workflow_conflict',
        message: error.message,
        action: 'Create/update the workflow and publish a version before retrying.',
        details,
      });
    default:
      return new WorkflowPackError({
        code: 'workflow_conflict',
        message: error.message,
        action:
          'Re-read workflow_def action "get" or workflow_run_admin action "status", then retry the action.',
        details,
      });
  }
}

export function lookupDomainErrorOf(
  error: DomainException,
  details: Record<string, unknown>,
  reason: string | undefined,
): WorkflowPackError | undefined {
  if (error instanceof WorkflowNotFound || reason === 'workflow_not_found') {
    return packError({
      code: 'workflow_not_found',
      message: error.message,
      action: 'Call workflow_def action "list" for the exact workflow ids.',
      details,
    });
  }
  if (error instanceof WorkflowVersionNotFound || reason === 'workflow_version_not_found') {
    return packError({
      code: 'workflow_version_not_found',
      message: error.message,
      action:
        'Call workflow_def action "get" without versionId to inspect the active/draft versions and ids.',
      details,
    });
  }
  if (error instanceof WorkflowTemplateNotFound || reason === 'workflow_template_not_found') {
    return packError({
      code: 'workflow_template_not_found',
      message: error.message,
      action:
        'Call workflow_template action "list" for the exact template ids (bundled templates use the bundled:<slug> prefix).',
      details,
    });
  }
  return undefined;
}

export function validationDomainErrorOf(
  error: DomainException,
  details: Record<string, unknown>,
  reason: string | undefined,
): WorkflowPackError | undefined {
  if (error instanceof WorkflowValidation) {
    return validationError(error, details);
  }
  if (reason !== 'spec_invalid' && reason !== 'export_document_invalid') {
    return undefined;
  }
  const issues = issuesOf(details);
  return packError({
    code:
      reason === 'export_document_invalid'
        ? 'workflow_import_invalid'
        : 'workflow_validation_failed',
    message: error.message,
    action: 'Fix the listed issues and retry.',
    details: issues === undefined ? details : { ...details, issues },
  });
}

export function workflowConflictErrorOf(
  error: DomainException,
  details: Record<string, unknown>,
): WorkflowPackError | undefined {
  return error instanceof WorkflowConflict ? conflictError(error, details) : undefined;
}
