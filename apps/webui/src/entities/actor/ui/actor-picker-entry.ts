import type { ActorPublic, DepartmentKind } from '@harnesys/contracts';

export interface ActorPickerActorEntry {
  kind: 'actor';
  actor: ActorPublic;
  disabledReason?: string;
}

export interface ActorPickerUnitEntry {
  kind: 'unit';
  id: string;
  name: string;
  departmentKind: DepartmentKind;
  leadName?: string | null;
  disabledReason?: string;
}

export interface ActorPickerUnitOption {
  id: string;
  name: string;
  departmentKind: DepartmentKind;
  leadName?: string | null;
  disabledReason?: string;
}

export type ActorPickerEntry = ActorPickerActorEntry | ActorPickerUnitEntry;

export interface ActorPickerGroup {
  id: string;
  label: string;
  entries: ActorPickerEntry[];
}

export function actorPickerGroups(
  actors: readonly ActorPublic[],
  units: readonly ActorPickerUnitOption[] = [],
): ActorPickerGroup[] {
  const people = actors.filter((actor) => actor.kind === 'user');
  const agents = actors.filter((actor) => actor.kind === 'agent');
  return [
    { id: 'people', label: 'People', entries: people.map(actorEntry) },
    { id: 'agents', label: 'Agents', entries: agents.map(actorEntry) },
    {
      id: 'units',
      label: 'Units',
      entries: units.map((unit) => ({ kind: 'unit' as const, ...unit })),
    },
  ].filter((group) => group.entries.length > 0);
}

function actorEntry(actor: ActorPublic): ActorPickerActorEntry {
  return { kind: 'actor', actor };
}

export function entryKey(entry: ActorPickerEntry): string {
  return entry.kind === 'actor' ? `actor:${entry.actor.id}` : `unit:${entry.id}`;
}

export function entryId(entry: ActorPickerEntry): string {
  return entry.kind === 'actor' ? entry.actor.id : entry.id;
}

export function matchesEntry(entry: ActorPickerEntry, query: string): boolean {
  if (!query) {
    return true;
  }
  if (entry.kind === 'unit') {
    return entry.name.toLowerCase().includes(query);
  }
  const { actor } = entry;
  return (
    actor.displayName.toLowerCase().includes(query) ||
    (actor.handle?.toLowerCase().includes(query) ?? false) ||
    actor.units.some((unit) => unit.name.toLowerCase().includes(query)) ||
    (actor.owner?.displayName.toLowerCase().includes(query) ?? false)
  );
}
