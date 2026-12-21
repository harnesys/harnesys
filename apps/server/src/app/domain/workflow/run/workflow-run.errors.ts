import {
  ConflictException,
  DomainException,
  EntityNotFoundException,
  ValidationException,
} from '@harnesys/brix';

export class WorkflowRunNotFoundException extends EntityNotFoundException {
  constructor(runId: string) {
    super(`Workflow run not found: ${runId}`, { runId });
  }
}

export class WorkflowStepNotFoundException extends EntityNotFoundException {
  constructor(pathKey: string, details?: Record<string, unknown>) {
    super(`Workflow step not found: ${pathKey}`, { pathKey, ...details });
  }
}

export class WorkflowHumanTaskNotFoundException extends EntityNotFoundException {
  constructor(taskId: string) {
    super(`Workflow human task not found: ${taskId}`, { taskId });
  }
}

export class WorkflowAmendmentNotFoundException extends EntityNotFoundException {
  constructor(amendmentId: string) {
    super(`Workflow amendment not found: ${amendmentId}`, { amendmentId });
  }
}

export class WorkflowRunValidationException extends ValidationException {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, details);
  }
}

export class WorkflowRunConflictException extends ConflictException {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, details);
  }
}

export class WorkflowRunIllegalStateException extends DomainException {
  constructor(message: string, details?: Record<string, unknown>) {
    super('WORKFLOW_RUN_ILLEGAL_STATE', message, details, 409);
  }
}

export class WorkflowAmendmentConflictException extends DomainException {
  constructor(message: string, details?: Record<string, unknown>) {
    super('WORKFLOW_AMENDMENT_CONFLICT', message, details, 409);
  }
}

export class WorkflowRunPolicyDeniedException extends DomainException {
  constructor(message: string, details?: Record<string, unknown>) {
    super('policy_denied', message, details, 403);
  }
}

export class WorkflowRunConfirmationRequiredException extends DomainException {
  constructor(message: string, details?: Record<string, unknown>) {
    super('confirmation_required', message, details, 409);
  }
}

export class WorkflowArtifactNotFoundException extends EntityNotFoundException {
  constructor(artifactId: string) {
    super(`Workflow artifact not found: ${artifactId}`, { artifactId });
  }
}
