import { DomainException } from '@harnesys/brix';

export class ActorNotFound extends DomainException {
  constructor(actorId: string) {
    super('ACTOR_NOT_FOUND', `Actor not found: ${actorId}`, { actorId }, 404);
  }
}

export class ActorDeparted extends DomainException {
  constructor(actorId: string) {
    super(
      'ACTOR_DEPARTED',
      `Actor ${actorId} has departed; choose an active teammate instead`,
      { actorId },
      409,
    );
  }
}

export class ActorInactive extends DomainException {
  constructor(actorId: string) {
    super(
      'ACTOR_INACTIVE',
      `Actor ${actorId} is inactive; restore the agent or choose another actor`,
      { actorId },
      409,
    );
  }
}

export class ActorKindMismatch extends DomainException {
  constructor(actorId: string, expected: string, actual: string) {
    super(
      'ACTOR_KIND_MISMATCH',
      `Actor ${actorId} is ${actual}, expected ${expected}`,
      { actorId, expected, actual },
      422,
    );
  }
}
