import { ConflictException, EntityNotFoundException, ValidationException } from '@harnesys/brix';

export class AgentNotFoundException extends EntityNotFoundException {
  constructor(agentId: string) {
    super(`Agent not found: ${agentId}`, { agentId });
  }
}

export class AgentValidationException extends ValidationException {
  constructor(message: string, details?: unknown) {
    super(message, details);
  }
}

export class AgentConflictException extends ConflictException {
  constructor(message: string) {
    super(message);
  }
}

export class AgentHasActiveRunException extends ConflictException {
  constructor(agentId: string, runIds: readonly string[]) {
    super(
      `Agent has an active run and cannot be deleted: ${agentId}; stop the run in its thread and retry`,
      { code: 'AgentHasActiveRun', agentId, runIds },
    );
  }
}
