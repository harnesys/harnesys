import type {
  FeedCatalogResponse,
  FeedEventCategory,
  FeedEventDescriptor,
} from '@harnesys/contracts';
import { SearchIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { Input } from '@/shared/ui/input';
import { FEED_SEVERITY_LABELS } from '../model/feed-rules-helpers';
import { FEED_SEVERITY_BADGE_CLASS } from '../model/feed-tones';

function eventCategoryGroups(catalog: FeedCatalogResponse): Array<{
  category: FeedEventCategory;
  events: FeedEventDescriptor[];
}> {
  const groups = new Map<string, { category: FeedEventCategory; events: FeedEventDescriptor[] }>();
  for (const category of catalog.categories) {
    groups.set(category.id, { category, events: [] });
  }
  for (const event of catalog.events) {
    let group = groups.get(event.category);
    if (!group) {
      const category = catalog.categories.find((entry) => entry.id === event.category) ?? {
        id: event.category,
        title: event.category,
        description: '',
      };
      group = { category, events: [] };
      groups.set(event.category, group);
    }
    group.events.push(event);
  }
  return [...groups.values()];
}

export function EventTypesPicker({
  catalog,
  selected,
  onChange,
}: {
  catalog?: FeedCatalogResponse;
  selected: string[];
  onChange: (values: string[]) => void;
}) {
  const [query, setQuery] = useState('');
  const idPrefix = useId();
  if (!catalog) {
    return <p className="text-muted-foreground text-xs">Loading event catalog…</p>;
  }
  const needle = query.trim().toLowerCase();
  const groups = eventCategoryGroups(catalog);
  const filteredGroups = groups
    .map(({ category, events }) => {
      const categoryMatches =
        needle.length === 0 ||
        category.title.toLowerCase().includes(needle) ||
        category.description.toLowerCase().includes(needle);
      const filtered = events.filter(
        (event) =>
          categoryMatches ||
          event.type.toLowerCase().includes(needle) ||
          event.title.toLowerCase().includes(needle) ||
          event.description.toLowerCase().includes(needle),
      );
      return { category, events: filtered };
    })
    .filter((group) => group.events.length > 0);
  if (catalog.events.length === 0 && selected.length === 0) {
    return <p className="text-muted-foreground text-xs">The event catalog is empty.</p>;
  }
  const knownEventTypes = new Set(catalog.events.map((event) => event.type));
  const unknownSelected = selected.filter((type) => !knownEventTypes.has(type));
  const toggleCategory = (eventTypes: string[], add: boolean) => {
    const next = add
      ? [...new Set([...selected, ...eventTypes])]
      : selected.filter((value) => !eventTypes.includes(value));
    onChange(next);
  };
  return (
    <div className="space-y-2.5">
      <div className="relative">
        <SearchIcon
          className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Filter event types"
          aria-label="Filter event types"
          className="h-7 pl-7 text-xs"
          data-testid="feed-rules-events-search"
        />
      </div>
      {filteredGroups.length === 0 && unknownSelected.length === 0 ? (
        <p className="text-muted-foreground text-xs">No event types match this filter.</p>
      ) : (
        filteredGroups.map(({ category, events }) => {
          const eventTypes = events.map((event) => event.type);
          const selectedCount = eventTypes.filter((type) => selected.includes(type)).length;
          const allSelected = selectedCount === eventTypes.length;
          return (
            <div key={category.id} className="rounded-md border border-border/70">
              <div className="flex items-start justify-between gap-2 border-border/60 border-b bg-muted/20 px-2.5 py-1.5">
                <div className="min-w-0">
                  <div className="font-medium text-xs">{category.title}</div>
                  {category.description ? (
                    <p className="text-[11px] text-muted-foreground leading-snug">
                      {category.description}
                    </p>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => toggleCategory(eventTypes, !allSelected)}
                  >
                    {allSelected ? 'Clear' : 'All'}
                  </Button>
                </div>
              </div>
              <div className="divide-y divide-border/50">
                {events.map((event, index) => {
                  const checked = selected.includes(event.type);
                  const checkboxId = `${idPrefix}-${category.id}-${index}`;
                  return (
                    <div
                      key={event.type}
                      className="flex items-start gap-2 px-2.5 py-1.5 hover:bg-muted/30"
                    >
                      <Checkbox
                        id={checkboxId}
                        checked={checked}
                        className="mt-0.5"
                        aria-label={event.title}
                        onCheckedChange={(value) => {
                          const next =
                            value === true
                              ? [...new Set([...selected, event.type])]
                              : selected.filter((value) => value !== event.type);
                          onChange(next);
                        }}
                      />
                      <label htmlFor={checkboxId} className="min-w-0 flex-1 cursor-pointer">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium text-xs">{event.title}</span>
                          <span
                            className={cn(
                              'rounded-full border px-1.5 py-px font-medium text-[9px] uppercase tracking-wide',
                              FEED_SEVERITY_BADGE_CLASS[event.severity],
                            )}
                          >
                            {FEED_SEVERITY_LABELS[event.severity]}
                          </span>
                        </span>
                        {event.description ? (
                          <span className="mt-0.5 block text-[11px] text-muted-foreground leading-snug">
                            {event.description}
                          </span>
                        ) : null}
                        <span className="mt-0.5 block font-mono text-[10px] text-muted-foreground/70">
                          {event.type}
                        </span>
                      </label>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })
      )}
      {unknownSelected.length > 0 ? (
        <div className="rounded-md border border-border/70 border-dashed">
          <div className="border-border/60 border-b bg-muted/20 px-2.5 py-1.5 font-medium text-xs">
            Other selected event types
          </div>
          <div className="divide-y divide-border/50">
            {unknownSelected.map((eventType, index) => {
              const checkboxId = `${idPrefix}-unknown-${index}`;
              return (
                <div
                  key={eventType}
                  className="flex items-start gap-2 px-2.5 py-1.5 hover:bg-muted/30"
                >
                  <Checkbox
                    id={checkboxId}
                    checked
                    className="mt-0.5"
                    aria-label={eventType}
                    onCheckedChange={() =>
                      onChange(selected.filter((value) => value !== eventType))
                    }
                  />
                  <label htmlFor={checkboxId} className="min-w-0 flex-1 cursor-pointer">
                    <span className="block truncate font-mono text-[11px]">{eventType}</span>
                    <span className="block text-[11px] text-muted-foreground">
                      Not in the current event catalog
                    </span>
                  </label>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
