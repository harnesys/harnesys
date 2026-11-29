import type { EventCatalogEntry } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { SearchIcon, XIcon } from 'lucide-react';
import { useState } from 'react';
import { eventCatalogQuery } from '@/shared/api/event-catalog';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { Field, FieldDescription, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { RowListSkeleton, SettingsErrorBanner } from '@/shared/ui/settings-kit';

function sourceAddonId(entry: EventCatalogEntry): string | null {
  return typeof entry.source === 'string' ? null : entry.source.addonId;
}

function isAvailable(entry: EventCatalogEntry): boolean {
  return typeof entry.source === 'string' || entry.source.available;
}

/**
 * Multi-select over the org event catalog: search by name/title, checkboxes,
 * and removable tokens for the selected patterns. Enter in the search box adds
 * the query as a raw pattern, so globs like `platform:issues:*` stay expressible.
 */
export function EventPickerField({
  orgId,
  value,
  onChange,
  onOpenAddon,
}: {
  orgId: string;
  value: string[];
  onChange: (events: string[]) => void;
  onOpenAddon: (addonId: string) => void;
}) {
  const catalog = useQuery(eventCatalogQuery(orgId));
  const [query, setQuery] = useState('');
  const selected = new Set(value);
  const needle = query.trim().toLowerCase();
  const entries = (catalog.data?.items ?? []).filter(
    (entry) =>
      !needle ||
      `${entry.name} ${entry.title ?? ''} ${entry.description ?? ''}`
        .toLowerCase()
        .includes(needle),
  );
  const toggle = (name: string): void => {
    const next = value.filter((item) => item !== name);
    if (!selected.has(name)) {
      next.push(name);
    }
    onChange(next);
  };
  const addPattern = (): void => {
    const pattern = query.trim();
    if (pattern === '' || selected.has(pattern)) {
      return;
    }
    onChange([...value, pattern]);
    setQuery('');
  };
  return (
    <Field>
      <FieldLabel>Events</FieldLabel>
      <div className="flex flex-col gap-2 rounded-lg border px-3 py-2" data-testid="event-picker">
        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              placeholder="Search events; Enter adds the text as a pattern"
              className="h-8 pl-8"
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  addPattern();
                }
              }}
              data-testid="event-picker-search"
            />
          </div>
          <span className="shrink-0 text-muted-foreground text-xs" data-testid="event-picker-count">
            {value.length} selected
          </span>
        </div>
        {value.length > 0 ? (
          <div className="flex flex-wrap gap-1">
            {value.map((event) => (
              <Badge key={event} variant="secondary" className="gap-1 font-mono text-[10px]">
                {event}
                <button
                  type="button"
                  aria-label={`Remove ${event}`}
                  className="inline-flex cursor-pointer items-center"
                  onClick={() => onChange(value.filter((item) => item !== event))}
                  data-testid={`event-token-remove-${event}`}
                >
                  <XIcon className="size-3" />
                </button>
              </Badge>
            ))}
          </div>
        ) : null}
        {catalog.isPending ? <RowListSkeleton rows={2} testId="event-picker-loading" /> : null}
        {catalog.isError ? (
          <SettingsErrorBanner message="The event catalog is unavailable right now." />
        ) : null}
        {!catalog.isPending && !catalog.isError && entries.length === 0 ? (
          <p className="text-muted-foreground text-xs">
            {catalog.data?.items.length === 0 ? 'No events declared yet' : 'No matches'}
          </p>
        ) : null}
        {entries.length > 0 ? (
          <div className="max-h-64 overflow-y-auto">
            {entries.map((entry) => (
              <EventOptionRow
                key={entry.name}
                entry={entry}
                checked={selected.has(entry.name)}
                onToggle={() => toggle(entry.name)}
                onOpenAddon={onOpenAddon}
              />
            ))}
          </div>
        ) : null}
      </div>
      <FieldDescription>
        Selected events build the comma-separated pattern list. A pattern with a `*` matches a whole
        namespace, domain or event segment.
      </FieldDescription>
    </Field>
  );
}

function EventOptionRow({
  entry,
  checked,
  onToggle,
  onOpenAddon,
}: {
  entry: EventCatalogEntry;
  checked: boolean;
  onToggle: () => void;
  onOpenAddon: (addonId: string) => void;
}) {
  const addonId = sourceAddonId(entry);
  const available = isAvailable(entry);
  const labelId = `event-option-${entry.name}`;
  return (
    <div
      className="flex min-w-0 items-center gap-2 rounded-md px-1 py-1 text-sm hover:bg-accent"
      data-testid={`event-option-${entry.name}`}
    >
      <Checkbox id={labelId} checked={checked} onCheckedChange={onToggle} />
      <label htmlFor={labelId} className="flex min-w-0 flex-1 cursor-pointer flex-col">
        <span className="truncate font-mono text-xs">{entry.name}</span>
        {entry.title || entry.description ? (
          <span className="truncate text-[11px] text-muted-foreground">
            {entry.title ?? entry.description}
          </span>
        ) : null}
      </label>
      {addonId === null ? (
        <Badge variant="outline" className="shrink-0 text-[10px]">
          platform
        </Badge>
      ) : (
        <Badge variant="outline" className="shrink-0 text-[10px]">
          {addonId}
        </Badge>
      )}
      {!available ? (
        <>
          <Badge variant="outline" className="shrink-0 text-[10px] text-destructive">
            unavailable
          </Badge>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="shrink-0"
            onClick={() => onOpenAddon(addonId ?? '')}
            data-testid={`event-open-addon-${entry.name}`}
          >
            Open add-on
          </Button>
        </>
      ) : null}
    </div>
  );
}
