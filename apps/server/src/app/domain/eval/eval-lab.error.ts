import {
  BusinessRuleException,
  ConflictException,
  EntityNotFoundException,
  ForbiddenException,
  ValidationException,
} from '@harnesys/brix';

export class EvalVariantNotFound extends EntityNotFoundException {
  constructor(variantId: string) {
    super(`Eval variant not found: ${variantId}`, { reason: 'variant_not_found', variantId });
  }
}

export class EvalVariantInUse extends ConflictException {
  constructor(variantId: string, referenceCount: number) {
    super('Eval variant is referenced by participants', {
      reason: 'variant_in_use',
      variantId,
      referenceCount,
    });
  }
}

export class EvalLabValidation extends ValidationException {
  constructor(reason: string, details: Record<string, unknown> = {}) {
    super(`Eval lab validation failed: ${reason}`, { ...details, reason });
  }
}

export class EvalLabLimit extends BusinessRuleException {
  constructor(reason: string, details: Record<string, unknown> = {}) {
    super(`Eval lab limit: ${reason}`, { ...details, reason });
  }
}

export class EvalPresetNotFound extends EntityNotFoundException {
  constructor(presetKey: string) {
    super(`Eval preset not found: ${presetKey}`, { reason: 'preset_not_found', presetKey });
  }
}

export class EvalSuiteNotFound extends EntityNotFoundException {
  constructor(suiteId: string) {
    super(`Eval suite not found: ${suiteId}`, { reason: 'suite_not_found', suiteId });
  }
}

export class EvalSuiteConflict extends ConflictException {
  constructor(reason: string, details: Record<string, unknown> = {}) {
    super(`Eval suite conflict: ${reason}`, { ...details, reason });
  }
}

export class EvalWorkspaceValidation extends ValidationException {
  constructor(reason: string, details: Record<string, unknown> = {}) {
    super(`Eval workspace validation failed: ${reason}`, { ...details, reason });
  }
}

export class EvalArtifactValidation extends ValidationException {
  constructor(reason: string, details: Record<string, unknown> = {}) {
    super(`Eval artifact validation failed: ${reason}`, { ...details, reason });
  }
}

export class EvalGradeValidation extends ValidationException {
  constructor(reason: string, details: Record<string, unknown> = {}) {
    super(`Eval grade validation failed: ${reason}`, { ...details, reason });
  }
}

export class EvalGradeConflict extends ConflictException {
  constructor(reason: string, details: Record<string, unknown> = {}) {
    super(`Eval grade conflict: ${reason}`, { ...details, reason });
  }
}

export class EvalJudgeFailure extends BusinessRuleException {
  constructor(reason: string, details: Record<string, unknown> = {}) {
    super(`Eval judge failed: ${reason}`, { ...details, reason });
  }
}

export class EvalLabPrincipalUnavailable extends ForbiddenException {
  constructor(details: Record<string, unknown> = {}) {
    super('eval_principal_unavailable', { ...details, reason: 'eval_principal_unavailable' });
  }
}

export class EvalScorecardNotFound extends EntityNotFoundException {
  constructor(scorecardId: string) {
    super(`Eval scorecard not found: ${scorecardId}`, {
      reason: 'scorecard_not_found',
      scorecardId,
    });
  }
}

export class EvalScorecardConflict extends ConflictException {
  constructor(reason: string, details: Record<string, unknown> = {}) {
    super(`Eval scorecard conflict: ${reason}`, { ...details, reason });
  }
}

export class EvalScorecardValidation extends ValidationException {
  constructor(reason: string, details: Record<string, unknown> = {}) {
    super(`Eval scorecard validation failed: ${reason}`, { ...details, reason });
  }
}
