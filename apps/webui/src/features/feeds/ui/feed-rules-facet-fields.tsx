import type { FeedSeverity } from '@harnesys/contracts';
import { ChevronDownIcon, SearchIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useId, useState } from 'react';
import { cn } from '@/shared/lib/utils';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/shared/ui/collapsible';
import { Input } from '@/shared/ui/input';
import { FEED_SEVERITIES, FEED_SEVERITY_LABELS } from '../model/feed-rules-helpers';
import { FEED_SEVERITY_BADGE_CLASS } from '../model/feed-tones';

export interface FacetOption {
  id: string;
  label: string;
  description?: string;
}

export function MatcherSection({
  title,
  count,
  defaultOpen = false,
  children,
}: {
  title: string;
  count: number;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="overflow-hidden rounded-lg border border-border bg-card"
    >
      <CollapsibleTrigger className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left font-medium text-sm transition-colors hover:bg-muted/40">
        <span className="flex items-center gap-2">
          {title}
          {count > 0 ? (
            <Badge variant="secondary" className="h-4 px-1.5 text-[10px] tabular-nums">
              {count}
            </Badge>
          ) : null}
        </span>
        <ChevronDownIcon
          className={cn(
            'size-4 shrink-0 text-muted-foreground transition-transform',
            open && 'rotate-180',
          )}
          aria-hidden
        />
      </CollapsibleTrigger>
      <CollapsibleContent className="border-border border-t px-3 py-2.5">
        {children}
      </CollapsibleContent>
    </Collapsible>
  );
}

export function SeverityPicker({
  selected,
  onToggle,
}: {
  selected: FeedSeverity[];
  onToggle: (severity: FeedSeverity) => void;
}) {
  const idPrefix = useId();
  return (
    <div className="flex flex-wrap gap-2">
      {FEED_SEVERITIES.map((severity) => {
        const checkboxId = `${idPrefix}-${severity}`;
        const active = selected.includes(severity);
        return (
          <div
            key={severity}
            className={cn(
              'flex items-center gap-1.5 rounded-full border px-2 py-1 text-xs transition-colors',
              active
                ? FEED_SEVERITY_BADGE_CLASS[severity]
                : 'border-border text-muted-foreground hover:bg-muted/40',
            )}
          >
            <Checkbox id={checkboxId} checked={active} onCheckedChange={() => onToggle(severity)} />
            <label htmlFor={checkboxId} className="cursor-pointer">
              {FEED_SEVERITY_LABELS[severity]}
            </label>
          </div>
        );
      })}
    </div>
  );
}

export function FacetChecklist({
  options,
  selected,
  onToggle,
  onSet,
  emptyText,
  testIdPrefix,
}: {
  options: readonly FacetOption[];
  selected: string[];
  onToggle: (value: string) => void;
  onSet: (values: string[]) => void;
  emptyText: string;
  testIdPrefix: string;
}) {
  const [query, setQuery] = useState('');
  const idPrefix = useId();
  const needle = query.trim().toLowerCase();
  const missingOptions = selected
    .filter((id) => !options.some((option) => option.id === id))
    .map((id) => ({ id, label: id, description: 'Not in the current list' }));
  const allOptions = [...options, ...missingOptions];
  const filtered = allOptions.filter(
    (option) =>
      needle.length === 0 ||
      option.label.toLowerCase().includes(needle) ||
      option.id.toLowerCase().includes(needle),
  );
  const selectedAvailable = allOptions.filter((option) => selected.includes(option.id));
  const allSelected = allOptions.length > 0 && selectedAvailable.length === allOptions.length;
  if (allOptions.length === 0) {
    return <p className="text-muted-foreground text-xs">{emptyText}</p>;
  }
  return (
    <div className="space-y-2">
      {allOptions.length > 6 ? (
        <div className="relative">
          <SearchIcon
            className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Filter"
            aria-label="Filter options"
            className="h-7 pl-7 text-xs"
          />
        </div>
      ) : null}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-muted-foreground">
          {selectedAvailable.length} of {allOptions.length} selected
        </span>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={() => {
            if (allSelected) {
              onSet(selected.filter((value) => !allOptions.some((option) => option.id === value)));
            } else {
              onSet([...new Set([...selected, ...allOptions.map((option) => option.id)])]);
            }
          }}
        >
          {allSelected ? 'Clear' : 'Select all'}
        </Button>
      </div>
      {filtered.length === 0 ? (
        <p className="text-muted-foreground text-xs">No matches.</p>
      ) : (
        <div className="max-h-44 space-y-0.5 overflow-y-auto pr-1">
          {filtered.map((option, index) => {
            const checkboxId = `${idPrefix}-${index}`;
            const checked = selected.includes(option.id);
            return (
              <div
                key={option.id}
                className="flex items-start gap-2 rounded-md px-1.5 py-1 hover:bg-muted/40"
              >
                <Checkbox
                  id={checkboxId}
                  checked={checked}
                  className="mt-0.5"
                  data-testid={`${testIdPrefix}-${option.id}`}
                  onCheckedChange={() => onToggle(option.id)}
                />
                <label htmlFor={checkboxId} className="min-w-0 flex-1 cursor-pointer">
                  <span className="block truncate text-xs">{option.label}</span>
                  {option.description ? (
                    <span className="block text-[11px] text-muted-foreground leading-snug">
                      {option.description}
                    </span>
                  ) : null}
                </label>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
