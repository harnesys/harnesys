import type { ActorPublic, ActorStatus } from '@harnesys/contracts';

export type PeopleKindFilter = 'all' | 'user' | 'agent';
export type PeopleStatusFilter = 'all' | ActorStatus;

export interface PeopleFilters {
  kind: PeopleKindFilter;
  unit: string;
  status: PeopleStatusFilter;
  owner: string;
  query: string;
}

export interface PeopleUnitOption {
  id: string;
  name: string;
}

export interface PeopleOwnerOption {
  id: string;
  displayName: string;
}

export const ALL_OWNERS = 'all';
export const MY_AGENTS = 'me';
export const NO_OWNER = 'none';
export const ALL_UNITS = 'all';
export const NO_UNIT = 'none';

export const INITIAL_PEOPLE_FILTERS: PeopleFilters = {
  kind: 'all',
  unit: ALL_UNITS,
  status: 'all',
  owner: ALL_OWNERS,
  query: '',
};

export function unitFilterValue(unitId: string): string {
  return `unit:${unitId}`;
}

export function ownerFilterValue(actorId: string): string {
  return `owner:${actorId}`;
}

export function directoryActors(
  actors: readonly ActorPublic[],
  status: PeopleStatusFilter,
): ActorPublic[] {
  if (status !== 'all') {
    return actors.filter((actor) => actor.status === status);
  }
  return actors.filter((actor) => actor.status !== 'departed');
}

export function filterPeople(
  actors: readonly ActorPublic[],
  filters: PeopleFilters,
  myActorId: string | null,
): ActorPublic[] {
  const query = filters.query.trim().toLowerCase();
  return directoryActors(actors, filters.status)
    .filter((actor) => {
      if (filters.kind !== 'all' && actor.kind !== filters.kind) {
        return false;
      }
      if (!matchesUnitFilter(actor, filters.unit)) {
        return false;
      }
      if (!matchesOwnerFilter(actor, filters.owner, myActorId)) {
        return false;
      }
      if (!query) {
        return true;
      }
      return (
        actor.displayName.toLowerCase().includes(query) ||
        (actor.handle?.toLowerCase().includes(query) ?? false) ||
        actor.units.some((unit) => unit.name.toLowerCase().includes(query)) ||
        (actor.owner?.displayName.toLowerCase().includes(query) ?? false)
      );
    })
    .sort((left, right) => {
      if (left.kind !== right.kind) {
        return left.kind === 'user' ? -1 : 1;
      }
      return left.displayName.localeCompare(right.displayName);
    });
}

function matchesUnitFilter(actor: ActorPublic, unit: string): boolean {
  if (unit === ALL_UNITS) {
    return true;
  }
  if (unit === NO_UNIT) {
    return actor.units.length === 0;
  }
  const unitId = unit.slice('unit:'.length);
  return actor.units.some((item) => item.id === unitId);
}

function matchesOwnerFilter(actor: ActorPublic, owner: string, myActorId: string | null): boolean {
  if (owner === ALL_OWNERS) {
    return true;
  }
  if (actor.kind !== 'agent') {
    return false;
  }
  if (owner === NO_OWNER) {
    return actor.owner === null;
  }
  if (owner === MY_AGENTS) {
    return actor.owner !== null && actor.owner.id === myActorId;
  }
  return actor.owner?.id === owner.slice('owner:'.length);
}

export function peopleUnitOptions(actors: readonly ActorPublic[]): PeopleUnitOption[] {
  const units = new Map<string, string>();
  for (const actor of actors) {
    for (const unit of actor.units) {
      units.set(unit.id, unit.name);
    }
  }
  return [...units.entries()]
    .map(([id, name]) => ({ id, name }))
    .sort((left, right) => left.name.localeCompare(right.name));
}

export function peopleOwnerOptions(actors: readonly ActorPublic[]): PeopleOwnerOption[] {
  const owners = new Map<string, string>();
  for (const actor of actors) {
    if (actor.kind === 'agent' && actor.owner) {
      owners.set(actor.owner.id, actor.owner.displayName);
    }
  }
  return [...owners.entries()]
    .map(([id, displayName]) => ({ id, displayName }))
    .sort((left, right) => left.displayName.localeCompare(right.displayName));
}
