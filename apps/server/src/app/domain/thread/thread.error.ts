import {
  ConflictException,
  DomainException,
  EntityNotFoundException,
  ValidationException,
} from '@harnesys/brix';

export class ThreadNotFoundException extends EntityNotFoundException {
  constructor(threadId: string) {
    super(`Thread not found: ${threadId}`, { threadId });
  }
}

export class ThreadValidationException extends ValidationException {
  constructor(message: string) {
    super(message);
  }
}

export class ThreadConflictException extends ConflictException {
  constructor(message: string) {
    super(message);
  }
}

export class ThreadForbidden extends DomainException {
  constructor(threadId: string) {
    super(
      'THREAD_FORBIDDEN',
      `Thread ${threadId} is private; ask an owner to add you before opening it`,
      { threadId },
      403,
    );
  }
}

export class ThreadKindImmutable extends DomainException {
  constructor(message: string) {
    super('THREAD_KIND_IMMUTABLE', message, undefined, 409);
  }
}

export class ThreadMemberInvalid extends DomainException {
  constructor(message: string, details?: unknown) {
    super('THREAD_MEMBER_INVALID', message, details, 422);
  }
}

export class MentionTargetNotMember extends DomainException {
  constructor(actorId: string) {
    super(
      'MENTION_TARGET_NOT_MEMBER',
      `Mention target ${actorId} is not a member of this thread`,
      { actorId },
      422,
    );
  }
}

export class ThreadInvariantException extends DomainException {
  constructor(message: string, details?: unknown) {
    super('THREAD_INVARIANT_VIOLATION', message, details);
  }
}

export class RunNotFoundException extends EntityNotFoundException {
  constructor(runId: string) {
    super(`Run not found: ${runId}`, { runId });
  }
}

export class RunConflictException extends ConflictException {
  constructor(
    message: string,
    details?: {
      runId?: string;
      pendingAskId?: string;
      agentId?: string;
      day?: string;
      spentUsd?: number;
      limitUsd?: number;
    },
  ) {
    super(message, details);
  }
}

export class CompactionNotConfiguredException extends DomainException {
  constructor() {
    super('compaction_not_configured', 'Compaction is not configured', undefined, 409);
  }
}
