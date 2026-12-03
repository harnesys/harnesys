import type {
  ActorKind,
  ActorPublic,
  ActorRef,
  ActorStatus,
  ActorUnitRef,
} from '@harnesys/contracts';

export type { ActorKind, ActorPublic, ActorRef, ActorStatus, ActorUnitRef };

export function actorKindLabel(kind: ActorKind): string {
  return kind === 'agent' ? 'Agent' : 'Person';
}

export function actorStatusLabel(status: ActorStatus): string {
  switch (status) {
    case 'active':
      return 'Active';
    case 'inactive':
      return 'Inactive';
    case 'departed':
      return 'Departed';
  }
}

export function actorStatusTone(status: ActorStatus): 'ok' | 'warn' | 'danger' {
  switch (status) {
    case 'active':
      return 'ok';
    case 'inactive':
      return 'warn';
    case 'departed':
      return 'danger';
  }
}

export function actorPrimaryUnit(actor: Pick<ActorPublic, 'units'>): ActorUnitRef | null {
  return actor.units.find((unit) => unit.isPrimary) ?? null;
}

export function actorUnitRoleLabel(unit: ActorUnitRef): string {
  switch (unit.role) {
    case 'lead':
      return 'Lead';
    case 'deputy':
      return 'Deputy';
    case 'member':
      return 'Member';
  }
}

export function actorMessageDisabledReason(actor: ActorRef): string | null {
  if (actor.status === 'active') {
    return null;
  }
  return actor.status === 'departed'
    ? 'This actor has left the organization.'
    : 'This actor is inactive. Reactivate them before messaging.';
}
