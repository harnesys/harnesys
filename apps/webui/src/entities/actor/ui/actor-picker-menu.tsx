import { Building2Icon, CheckIcon, SearchIcon } from 'lucide-react';
import { useState } from 'react';
import { departmentKindLabel } from '@/entities/department';
import { useSessionStore } from '@/entities/session';
import { useThreadStore } from '@/entities/thread';
import { cn } from '@/shared/lib/utils';
import { RowChip } from '@/shared/ui/capability-rows';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/shared/ui/input-group';
import { actorPrimaryUnit, actorStatusLabel, actorUnitRoleLabel } from '../model/actor';
import { ActorAvatar } from './actor-avatar';
import { ActorKindBadge, ActorStatusBadge } from './actor-badges';
import {
  type ActorPickerEntry,
  type ActorPickerGroup,
  entryId,
  entryKey,
  matchesEntry,
} from './actor-picker-entry';

export interface ActorPickerClear {
  label: string;
  checked: boolean;
  onClear: () => void;
}

export interface ActorPickerMenuProps {
  groups: readonly ActorPickerGroup[];
  searchPlaceholder?: string;
  emptyText?: string;
  /** 'multi' keeps rows toggleable: the caller owns the selection set. */
  selection?: 'single' | 'multi';
  /** Raw entry ids (actor or unit ids) rendered with a check mark. */
  checkedIds?: readonly string[];
  clear?: ActorPickerClear;
  className?: string;
  /** Overrides the scroll cap classes on the list container (inline embeds scroll in the parent). */
  listClassName?: string;
  onPick: (entry: ActorPickerEntry) => void;
}

export function ActorPickerMenu({
  groups,
  searchPlaceholder = 'Search people and agents',
  emptyText = 'No matching actors',
  selection = 'single',
  checkedIds = [],
  clear,
  className,
  listClassName,
  onPick,
}: ActorPickerMenuProps) {
  const [search, setSearch] = useState('');
  const activeAgentIds = useActiveAgentIds();
  const checked = new Set(checkedIds);
  const query = search.trim().toLowerCase();
  const visibleGroups = groups
    .map((group) => ({
      ...group,
      entries: group.entries.filter((entry) => matchesEntry(entry, query)),
    }))
    .filter((group) => group.entries.length > 0);
  const showClear = clear && (!query || clear.label.toLowerCase().includes(query));
  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <InputGroup>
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
      {visibleGroups.length === 0 && !showClear ? (
        <p className="px-2 py-3 text-muted-foreground text-xs">{emptyText}</p>
      ) : (
        <div className={cn('flex max-h-72 flex-col gap-2 overflow-y-auto', listClassName)}>
          {showClear && clear ? (
            <button
              type="button"
              className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-sm transition-colors hover:bg-accent"
              onClick={clear.onClear}
            >
              <span className="min-w-0 flex-1 truncate">{clear.label}</span>
              {clear.checked ? <CheckIcon className="size-3.5 shrink-0 text-primary" /> : null}
            </button>
          ) : null}
          {visibleGroups.map((group) => (
            <div key={group.id} className="flex flex-col gap-0.5">
              <p className="px-1.5 font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
                {group.label}
              </p>
              {group.entries.map((entry) => (
                <ActorPickerRow
                  key={entryKey(entry)}
                  entry={entry}
                  checked={checked.has(entryId(entry))}
                  selection={selection}
                  activeAgentIds={activeAgentIds}
                  onPick={() => onPick(entry)}
                />
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ActorPickerRow({
  entry,
  checked,
  selection,
  activeAgentIds,
  onPick,
}: {
  entry: ActorPickerEntry;
  checked: boolean;
  selection: 'single' | 'multi';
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
        {checked ? <CheckIcon className="size-3.5 shrink-0 text-primary" /> : null}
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
      aria-pressed={selection === 'multi' ? checked : undefined}
      className={cn(
        'flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-accent',
        entry.disabledReason && 'opacity-50',
        selection === 'multi' && checked && 'bg-accent/60',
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
      {checked ? <CheckIcon className="size-3.5 shrink-0 text-primary" /> : null}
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
