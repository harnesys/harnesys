import type { ActorPublic, ActorRef, DepartmentKind } from '@harnesys/contracts';
import { Building2Icon, SearchIcon } from 'lucide-react';
import { useState } from 'react';
import { departmentKindLabel } from '@/entities/department';
import { useSessionStore } from '@/entities/session';
import { useThreadStore } from '@/entities/thread';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { RowChip } from '@/shared/ui/capability-rows';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/shared/ui/input-group';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';
import { actorPrimaryUnit, actorStatusLabel, actorUnitRoleLabel } from '../model/actor';
import { ActorAvatar } from './actor-avatar';
import { ActorKindBadge, ActorStatusBadge } from './actor-badges';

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

export function ActorPicker({
  groups,
  value,
  placeholder = 'Select an actor',
  searchPlaceholder = 'Search people and agents',
  emptyText = 'No matching actors',
  disabled = false,
  testId,
  onSelect,
}: {
  groups: readonly ActorPickerGroup[];
  value?: ActorRef | null;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  disabled?: boolean;
  testId?: string;
  onSelect: (entry: ActorPickerEntry) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const activeAgentIds = useActiveAgentIds();
  const query = search.trim().toLowerCase();
  const visibleGroups = groups
    .map((group) => ({
      ...group,
      entries: group.entries.filter((entry) => matchesEntry(entry, query)),
    }))
    .filter((group) => group.entries.length > 0);
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setSearch('');
        }
      }}
    >
      <PopoverTrigger
        disabled={disabled}
        render={
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-auto min-h-7 w-full justify-start gap-2 py-1"
            data-testid={testId}
          />
        }
      >
        {value ? (
          <>
            <ActorAvatar actor={value} size="sm" />
            <span className="min-w-0 flex-1 truncate text-left">{value.displayName}</span>
            <ActorKindBadge kind={value.kind} />
          </>
        ) : (
          <span className="text-muted-foreground">{placeholder}</span>
        )}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-2">
        <InputGroup className="mb-2">
          <InputGroupAddon>
            <SearchIcon />
          </InputGroupAddon>
          <InputGroupInput
            value={search}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            autoFocus
            onChange={(event) => setSearch(event.target.value)}
          />
        </InputGroup>
        {visibleGroups.length === 0 ? (
          <p className="px-2 py-3 text-muted-foreground text-xs">{emptyText}</p>
        ) : (
          <div className="flex max-h-72 flex-col gap-2 overflow-y-auto">
            {visibleGroups.map((group) => (
              <div key={group.id} className="flex flex-col gap-0.5">
                <p className="px-1.5 font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
                  {group.label}
                </p>
                {group.entries.map((entry) => (
                  <ActorPickerRow
                    key={entryKey(entry)}
                    entry={entry}
                    activeAgentIds={activeAgentIds}
                    onPick={() => {
                      setOpen(false);
                      setSearch('');
                      onSelect(entry);
                    }}
                  />
                ))}
              </div>
            ))}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

function ActorPickerRow({
  entry,
  activeAgentIds,
  onPick,
}: {
  entry: ActorPickerEntry;
  activeAgentIds: ReadonlySet<string>;
  onPick: () => void;
}) {
  if (entry.kind === 'unit') {
    return (
      <button
        type="button"
        disabled={Boolean(entry.disabledReason)}
        title={entry.disabledReason}
        className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-accent disabled:opacity-50"
        onClick={onPick}
      >
        <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <Building2Icon className="size-3.5" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm">{entry.name}</span>
          <span className="truncate text-[11px] text-muted-foreground">
            {departmentKindLabel(entry.departmentKind)} ·{' '}
            {entry.leadName ? `lead: ${entry.leadName}` : 'routes to its lead'}
          </span>
        </span>
        <RowChip tone="neutral">Unit</RowChip>
      </button>
    );
  }
  const { actor } = entry;
  const primary = actorPrimaryUnit(actor);
  const activeRun = actor.agentId !== null && activeAgentIds.has(actor.agentId);
  const secondary = [
    actorStatusLabel(actor.status),
    primary ? `${primary.name} · ${actorUnitRoleLabel(primary)}` : 'No primary unit',
    actor.kind === 'agent' && actor.owner ? `owner: ${actor.owner.displayName}` : null,
    actor.openAssignments !== null
      ? `${actor.openAssignments} open assignment${actor.openAssignments === 1 ? '' : 's'}`
      : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <button
      type="button"
      disabled={Boolean(entry.disabledReason)}
      title={entry.disabledReason}
      className={cn(
        'flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-accent',
        entry.disabledReason && 'opacity-50',
      )}
      onClick={onPick}
    >
      <ActorAvatar actor={actor} size="md" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-sm">{actor.displayName}</span>
          <ActorKindBadge kind={actor.kind} />
          {activeRun ? <RowChip tone="ok">Running</RowChip> : null}
        </span>
        <span className="truncate text-[11px] text-muted-foreground">
          {entry.disabledReason ?? secondary}
        </span>
      </span>
      {actor.status !== 'active' ? <ActorStatusBadge status={actor.status} /> : null}
    </button>
  );
}

function useActiveAgentIds(): ReadonlySet<string> {
  const threads = useThreadStore((state) => state.items);
  const activeRuns = useSessionStore((state) => state.activeRuns);
  const ids = new Set<string>();
  for (const thread of threads) {
    if (thread.agentId !== null && activeRuns[thread.id]) {
      ids.add(thread.agentId);
    }
  }
  return ids;
}

function entryKey(entry: ActorPickerEntry): string {
  return entry.kind === 'actor' ? `actor:${entry.actor.id}` : `unit:${entry.id}`;
}

function matchesEntry(entry: ActorPickerEntry, query: string): boolean {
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
