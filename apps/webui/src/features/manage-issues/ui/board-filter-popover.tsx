import type { BoardStatus, IssueType } from '@harnesys/studio-shared';
import { ISSUE_TYPES } from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import { ArchiveIcon, ChevronDownIcon, FilterIcon, XIcon } from 'lucide-react';
import {
  ActorAvatar,
  ActorPicker,
  type ActorPickerEntry,
  actorPickerGroups,
} from '@/entities/actor';
import { useIssueLabelStore } from '@/entities/issue';
import { orgActorsQuery } from '@/shared/api';
import { Button } from '@/shared/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';
import { Switch } from '@/shared/ui/switch';
import { sortedStatuses } from '../model/board-columns';
import { activeFilterCount } from '../model/issue-filters';
import { ISSUE_PRIORITY_OPTIONS, issueTypeIcon, priorityMeta } from '../model/issue-meta';
import type { IssueFilters } from '../model/issue-view.store';

function toggleIn<T>(items: T[], value: T): T[] {
  return items.includes(value) ? items.filter((item) => item !== value) : [...items, value];
}

function FilterRow({
  icon,
  label,
  checked,
  onToggle,
  testId,
}: {
  icon: React.ReactNode;
  label: string;
  checked: boolean;
  onToggle: (checked: boolean) => void;
  testId: string;
}) {
  return (
    <label
      htmlFor={testId}
      className="flex cursor-default select-none items-center gap-2 rounded-md px-1.5 py-1 text-sm outline-hidden focus-within:bg-accent focus-within:text-accent-foreground hover:bg-accent hover:text-accent-foreground"
    >
      <span className="flex shrink-0 items-center text-muted-foreground [&_svg]:size-3">
        {icon}
      </span>
      <span className="flex-1 text-xs">{label}</span>
      <Switch
        id={testId}
        size="sm"
        checked={checked}
        data-testid={testId}
        onCheckedChange={(value) => onToggle(value)}
      />
    </label>
  );
}

function assigneeKindFilterLabel(kind: 'user' | 'agent' | 'none'): string {
  if (kind === 'user') {
    return 'People';
  }
  return kind === 'agent' ? 'Agents' : 'Unassigned';
}

function FilterGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-0.5">
      <h5 className="px-1.5 py-1 font-medium text-muted-foreground text-xs uppercase tracking-wider">
        {title}
      </h5>
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}

export function BoardFilterPanel({
  orgId,
  filters,
  statuses,
  onPatch,
}: {
  orgId: string;
  filters: IssueFilters;
  statuses: BoardStatus[];
  onPatch: (patch: Partial<IssueFilters>) => void;
}) {
  const labels = useIssueLabelStore((state) => state.items);
  const actorsQuery = useQuery(orgActorsQuery(orgId));
  const actors = actorsQuery.data?.items ?? [];
  const selectedActors = filters.assigneeActorIds.flatMap((actorId) => {
    const actor = actors.find((item) => item.id === actorId);
    return actor ? [actor] : [];
  });
  const groups = actorPickerGroups(actors);
  const addAssignee = (entry: ActorPickerEntry): void => {
    if (entry.kind !== 'actor' || filters.assigneeActorIds.includes(entry.actor.id)) {
      return;
    }
    onPatch({ assigneeActorIds: [...filters.assigneeActorIds, entry.actor.id] });
  };
  return (
    <div className="flex flex-col gap-2">
      <FilterGroup title="View">
        <FilterRow
          icon={<ArchiveIcon />}
          label="Archived"
          checked={filters.archived}
          onToggle={(checked) => onPatch({ archived: checked })}
          testId="issue-filter-archived"
        />
      </FilterGroup>
      <FilterGroup title="Status">
        {sortedStatuses(statuses).map((status: BoardStatus) => (
          <FilterRow
            key={status.key}
            icon={
              <span
                className="size-2 rounded-full"
                style={{ backgroundColor: status.color ?? '#94a3b8' }}
              />
            }
            label={status.label}
            checked={filters.statuses.includes(status.key)}
            onToggle={() => onPatch({ statuses: toggleIn<string>(filters.statuses, status.key) })}
            testId={`issue-filter-status-${status.key}`}
          />
        ))}
      </FilterGroup>
      <FilterGroup title="Priority">
        {ISSUE_PRIORITY_OPTIONS.map((value: number) => {
          const meta = priorityMeta(value);
          return (
            <FilterRow
              key={value}
              icon={meta.icon}
              label={meta.label}
              checked={filters.priorities.includes(value)}
              onToggle={() => onPatch({ priorities: toggleIn(filters.priorities, value) })}
              testId={`issue-filter-priority-${value}`}
            />
          );
        })}
      </FilterGroup>
      <FilterGroup title="Type">
        {ISSUE_TYPES.map((type: IssueType) => (
          <FilterRow
            key={type}
            icon={issueTypeIcon(type)}
            label={type}
            checked={filters.types.includes(type)}
            onToggle={() => onPatch({ types: toggleIn<IssueType>(filters.types, type) })}
            testId={`issue-filter-type-${type}`}
          />
        ))}
      </FilterGroup>
      {labels.length > 0 ? (
        <FilterGroup title="Labels">
          {labels.map((label) => (
            <FilterRow
              key={label.id}
              icon={
                <span className="size-2 rounded-full" style={{ backgroundColor: label.color }} />
              }
              label={label.title}
              checked={filters.labels.includes(label.id)}
              onToggle={() => onPatch({ labels: toggleIn(filters.labels, label.id) })}
              testId={`issue-filter-label-${label.id}`}
            />
          ))}
        </FilterGroup>
      ) : null}
      {groups.length > 0 ? (
        <FilterGroup title="Assignee">
          {selectedActors.length > 0 ? (
            <div className="flex flex-wrap gap-1 px-1.5 pb-1">
              {selectedActors.map((actor) => (
                <span
                  key={actor.id}
                  className="flex min-w-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px]"
                >
                  <ActorAvatar actor={actor} size="xs" />
                  <span className="max-w-24 truncate">{actor.displayName}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${actor.displayName} from the assignee filter`}
                    onClick={() =>
                      onPatch({
                        assigneeActorIds: filters.assigneeActorIds.filter((id) => id !== actor.id),
                      })
                    }
                  >
                    <XIcon className="size-3" />
                  </button>
                </span>
              ))}
            </div>
          ) : null}
          <ActorPicker
            groups={groups}
            placeholder="Add assignee filter"
            searchPlaceholder="Search people and agents"
            testId="issue-filter-assignee-picker"
            onSelect={addAssignee}
          />
          {(['user', 'agent', 'none'] as const).map((kind) => (
            <FilterRow
              key={kind}
              icon={<span className="size-2 rounded-full bg-muted-foreground/40" />}
              label={assigneeKindFilterLabel(kind)}
              checked={filters.assigneeKinds.includes(kind)}
              onToggle={() => onPatch({ assigneeKinds: toggleIn(filters.assigneeKinds, kind) })}
              testId={`issue-filter-assignee-kind-${kind}`}
            />
          ))}
        </FilterGroup>
      ) : null}
    </div>
  );
}

export function BoardFilterPopover({
  orgId,
  filters,
  statuses,
  onPatch,
}: {
  orgId: string;
  filters: IssueFilters;
  statuses: BoardStatus[];
  onPatch: (patch: Partial<IssueFilters>) => void;
}) {
  const count = activeFilterCount(filters);
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button variant="outline" size="sm" className="gap-1.5">
            <FilterIcon />
            Filter
            {count > 0 ? (
              <span className="rounded-full bg-primary px-1.5 font-mono text-[10px] text-primary-foreground">
                {count}
              </span>
            ) : (
              <ChevronDownIcon />
            )}
          </Button>
        }
      />
      <PopoverContent align="end" sideOffset={4} className="w-56 p-1">
        <BoardFilterPanel orgId={orgId} filters={filters} statuses={statuses} onPatch={onPatch} />
      </PopoverContent>
    </Popover>
  );
}
