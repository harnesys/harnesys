import {
  BusinessRuleException,
  ConflictException,
  EntityNotFoundException,
  ValidationException,
} from '@harnesys/brix';

export class EvalBenchNotFound extends EntityNotFoundException {
  constructor(benchId: string) {
    super(`Eval bench not found: ${benchId}`, { reason: 'bench_not_found', benchId });
  }
}

export class EvalParticipantNotFound extends EntityNotFoundException {
  constructor(participantId: string) {
    super(`Eval participant not found: ${participantId}`, {
      reason: 'participant_not_found',
      participantId,
    });
  }
}

export class EvalParticipantLimit extends BusinessRuleException {
  constructor(reason: string, details: Record<string, unknown> = {}) {
    super(`Eval participant limit: ${reason}`, { ...details, reason });
  }
}

export class EvalInvalidState extends ConflictException {
  constructor(reason: string, details: Record<string, unknown> = {}) {
    super(`Eval bench state conflict: ${reason}`, { ...details, reason });
  }
}

export class EvalRunnerUnavailable extends BusinessRuleException {
  constructor(reason: string, details: Record<string, unknown> = {}) {
    super(`Eval runner unavailable: ${reason}`, { ...details, reason });
  }
}

export class EvalValidation extends ValidationException {
  constructor(reason: string, details: Record<string, unknown> = {}) {
    super(`Eval validation failed: ${reason}`, { ...details, reason });
  }
}

export class EvalVerdictInvalid extends BusinessRuleException {
  constructor(reason: string, details: Record<string, unknown> = {}) {
    super(`Eval verdict invalid: ${reason}`, { ...details, reason });
  }
}
