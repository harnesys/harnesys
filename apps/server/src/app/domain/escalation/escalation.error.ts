import { DomainException, EntityNotFoundException } from '@harnesys/brix';

export class EscalationPolicyNotFound extends EntityNotFoundException {
  constructor(policyId: string) {
    super(`Escalation policy not found: ${policyId}`, { policyId });
  }
}

export class EscalationInvalidStep extends DomainException {
  constructor(message: string, details?: Record<string, unknown>) {
    super('ESCALATION_INVALID_STEP', message, details, 422);
  }
}

export class EscalationNoPendingStep extends DomainException {
  constructor(message: string, details?: Record<string, unknown>) {
    super('ESCALATION_NO_PENDING_STEP', message, details, 409);
  }
}

export class EscalationTargetUnresolved extends DomainException {
  constructor(message: string, details?: Record<string, unknown>) {
    super('ESCALATION_TARGET_UNRESOLVED', message, details, 422);
  }
}

export class EscalationStepInFlight extends DomainException {
  constructor(message: string, details?: Record<string, unknown>) {
    super('ESCALATION_STEP_IN_FLIGHT', message, details, 409);
  }
}
