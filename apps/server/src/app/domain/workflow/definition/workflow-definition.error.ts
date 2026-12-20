import { ConflictException, EntityNotFoundException, ValidationException } from '@harnesys/brix';

export class WorkflowNotFound extends EntityNotFoundException {
  constructor(workflowId: string) {
    super(`Workflow not found: ${workflowId}`, { reason: 'workflow_not_found', workflowId });
  }
}

export class WorkflowVersionNotFound extends EntityNotFoundException {
  constructor(versionId: string) {
    super(`Workflow version not found: ${versionId}`, {
      reason: 'workflow_version_not_found',
      versionId,
    });
  }
}

export class WorkflowTemplateNotFound extends EntityNotFoundException {
  constructor(templateId: string) {
    super(`Workflow template not found: ${templateId}`, {
      reason: 'workflow_template_not_found',
      templateId,
    });
  }
}

export class WorkflowConflict extends ConflictException {
  constructor(reason: string, details: Record<string, unknown> = {}) {
    super(`Workflow conflict: ${reason}`, { ...details, reason });
  }
}

export class WorkflowValidation extends ValidationException {
  constructor(reason: string, details: Record<string, unknown> = {}) {
    super(`Workflow validation failed: ${reason}`, { ...details, reason });
  }
}
