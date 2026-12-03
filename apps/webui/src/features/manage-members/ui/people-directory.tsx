import type { ActorPublic } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { SearchIcon, XIcon } from 'lucide-react';
import { useState } from 'react';
import {
  ActorAvatar,
  ActorCardSheet,
  ActorKindBadge,
  ActorStatusBadge,
  actorPrimaryUnit,
  actorUnitRoleLabel,
} from '@/entities/actor';
import { useMessageActor } from '@/features/message-actor';
import { myActorQuery } from '@/shared/api';
import { Button } from '@/shared/ui/button';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '@/shared/ui/input-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { RowListSkeleton, SettingsEmpty, SettingsErrorBanner } from '@/shared/ui/settings-kit';
import { Tabs, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import {
  ALL_OWNERS,
  ALL_UNITS,
  filterPeople,
  MY_AGENTS,
  NO_OWNER,
  NO_UNIT,
  ownerFilterValue,
  type PeopleFilters,
  type PeopleKindFilter,
  type PeopleStatusFilter,
  peopleOwnerOptions,
  peopleUnitOptions,
  unitFilterValue,
} from '../model/people-filters';

const KIND_FILTERS: readonly { value: PeopleKindFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'user', label: 'People' },
  { value: 'agent', label: 'Agents' },
];

const STATUS_FILTERS: readonly { value: PeopleStatusFilter; label: string }[] = [
  { value: 'all', label: 'Any status' },
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
  { value: 'departed', label: 'Departed' },
];

const initialFilters: PeopleFilters = {
  kind: 'all',
  unit: ALL_UNITS,
  status: 'all',
  owner: ALL_OWNERS,
  query: '',
};

export function PeopleDirectory({
  orgId,
  actors,
  loading,
  error,
  onRetry,
}: {
  orgId: string;
  actors: readonly ActorPublic[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}) {
  const me = useQuery(myActorQuery(orgId));
  const messageActor = useMessageActor();
  const [filters, setFilters] = useState<PeopleFilters>(initialFilters);
  const [cardActor, setCardActor] = useState<ActorPublic | null>(null);
  const myActorId = me.data?.id ?? null;
  const visible = filterPeople(actors, filters, myActorId);
  const unitOptions = peopleUnitOptions(actors);
  const ownerOptions = peopleOwnerOptions(actors);
  const unitItems = {
    [ALL_UNITS]: 'Any unit',
    [NO_UNIT]: 'No unit',
    ...Object.fromEntries(unitOptions.map((unit) => [unitFilterValue(unit.id), unit.name])),
  };
  const ownerItems = {
    [ALL_OWNERS]: 'Any owner',
    ...(me.data ? { [MY_AGENTS]: 'My agents' } : {}),
    [NO_OWNER]: 'No owner',
    ...Object.fromEntries(
      ownerOptions.map((owner) => [ownerFilterValue(owner.id), owner.displayName]),
    ),
  };
  const patch = (next: Partial<PeopleFilters>) => {
    setFilters((current) => ({ ...current, ...next }));
  };
  return (
    <div className="flex flex-col gap-3" data-testid="people-directory">
      <div className="flex flex-wrap items-center gap-2">
        <Tabs
          value={filters.kind}
          onValueChange={(next) => {
            if (next === 'all' || next === 'user' || next === 'agent') {
              patch(next === 'user' ? { kind: next, owner: ALL_OWNERS } : { kind: next });
            }
          }}
        >
          <TabsList>
            {KIND_FILTERS.map((filter) => (
              <TabsTrigger key={filter.value} value={filter.value}>
                {filter.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <Select
          value={filters.unit}
          items={unitItems}
          onValueChange={(next) => patch({ unit: next ?? ALL_UNITS })}
        >
          <SelectTrigger size="sm" className="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_UNITS}>Any unit</SelectItem>
            <SelectItem value={NO_UNIT}>No unit</SelectItem>
            {unitOptions.map((unit) => (
              <SelectItem key={unit.id} value={unitFilterValue(unit.id)}>
                {unit.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={filters.status}
          items={Object.fromEntries(STATUS_FILTERS.map((item) => [item.value, item.label]))}
          onValueChange={(next) => {
            if (next === 'all' || next === 'active' || next === 'inactive' || next === 'departed') {
              patch({ status: next });
            }
          }}
        >
          <SelectTrigger size="sm" className="w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STATUS_FILTERS.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={filters.owner}
          items={ownerItems}
          onValueChange={(next) => {
            const owner = next ?? ALL_OWNERS;
            patch(owner === ALL_OWNERS ? { owner } : { owner, kind: 'agent' });
          }}
        >
          <SelectTrigger size="sm" className="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_OWNERS}>Any owner</SelectItem>
            {me.data ? <SelectItem value={MY_AGENTS}>My agents</SelectItem> : null}
            <SelectItem value={NO_OWNER}>No owner</SelectItem>
            {ownerOptions.map((owner) => (
              <SelectItem key={owner.id} value={ownerFilterValue(owner.id)}>
                {owner.displayName}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <InputGroup className="w-full sm:w-56">
          <InputGroupAddon>
            <SearchIcon />
          </InputGroupAddon>
          <InputGroupInput
            value={filters.query}
            placeholder="Search people and agents"
            aria-label="Search people and agents"
            onChange={(event) => patch({ query: event.target.value })}
          />
          {filters.query.length > 0 ? (
            <InputGroupAddon align="inline-end">
              <InputGroupButton
                size="icon-xs"
                aria-label="Clear search"
                onClick={() => patch({ query: '' })}
              >
                <XIcon />
              </InputGroupButton>
            </InputGroupAddon>
          ) : null}
        </InputGroup>
      </div>

      {loading ? <RowListSkeleton rows={4} testId="people-loading" /> : null}
      {error ? (
        <SettingsErrorBanner message={error} onRetry={onRetry} testId="people-error" />
      ) : null}
      {!loading && !error && actors.length === 0 ? (
        <SettingsEmpty
          title="No actors yet"
          description="People appear after they join; agents appear after they are created."
          testId="people-empty"
        />
      ) : null}
      {!loading && !error && actors.length > 0 && visible.length === 0 ? (
        <SettingsEmpty
          title="No matches"
          description="No people or agents match the current filters."
          action={
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setFilters(initialFilters)}
            >
              Clear filters
            </Button>
          }
          testId="people-no-matches"
        />
      ) : null}
      {visible.length > 0 ? (
        <div className="flex flex-col divide-y divide-border/30 rounded-lg border">
          {visible.map((actor) => (
            <ActorRow key={actor.id} actor={actor} onOpen={() => setCardActor(actor)} />
          ))}
        </div>
      ) : null}

      <ActorCardSheet
        actor={cardActor}
        actors={actors}
        open={cardActor !== null}
        onClose={() => setCardActor(null)}
        onMessage={messageActor}
      />
    </div>
  );
}

function ActorRow({ actor, onOpen }: { actor: ActorPublic; onOpen: () => void }) {
  const primary = actorPrimaryUnit(actor);
  const secondary = [
    primary ? `${primary.name} · ${actorUnitRoleLabel(primary)}` : 'No primary unit',
    actor.kind === 'agent' && actor.owner ? `owner: ${actor.owner.displayName}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <button
      type="button"
      className="flex min-w-0 items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-muted/30"
      data-testid={`people-actor-${actor.id}`}
      onClick={onOpen}
    >
      <ActorAvatar actor={actor} size="md" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate font-medium text-sm">{actor.displayName}</span>
          <ActorKindBadge kind={actor.kind} />
          {actor.units.length > 1 ? (
            <span className="shrink-0 text-[10px] text-muted-foreground">
              {actor.units.length} units
            </span>
          ) : null}
        </span>
        <span className="truncate text-[11px] text-muted-foreground">{secondary}</span>
      </span>
      {actor.openAssignments !== null ? (
        <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
          {actor.openAssignments} open
        </span>
      ) : null}
      <ActorStatusBadge status={actor.status} />
    </button>
  );
}
