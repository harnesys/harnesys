import { ChevronDownIcon, SearchIcon, XIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { Input } from '@/shared/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';
import { Spinner } from '@/shared/ui/spinner';

function mergeNames(options: readonly string[], values: readonly string[]): string[] {
  return [...new Set([...values, ...options])].sort((left, right) => left.localeCompare(right));
}

export function WorkflowAgentSkillsField({
  values,
  options,
  pending = false,
  error = false,
  emptyText,
  onChange,
}: {
  values: readonly string[];
  options: readonly string[];
  pending?: boolean;
  error?: boolean;
  emptyText: string;
  onChange: (next: string[]) => void;
}) {
  const baseId = useId();
  const triggerId = `${baseId}-trigger`;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const catalog = new Set(options);
  const merged = mergeNames(options, values);
  const needle = query.trim().toLowerCase();
  const filtered =
    needle.length === 0 ? merged : merged.filter((name) => name.toLowerCase().includes(needle));
  const toggle = (name: string, checked: boolean) => {
    if (checked) {
      onChange(values.includes(name) ? [...values] : [...values, name]);
    } else {
      onChange(values.filter((item) => item !== name));
    }
  };
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={triggerId} className="font-medium text-[11px]">
        Skills
      </label>
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          setQuery('');
        }}
      >
        <PopoverTrigger
          render={
            <Button
              id={triggerId}
              type="button"
              variant="outline"
              size="sm"
              className="h-auto min-h-7 w-full justify-between gap-1.5 px-2 py-1 text-left font-normal"
              aria-label="Skills"
              data-testid="wf-node-agent-skills"
            />
          }
        >
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
            {values.length === 0 ? (
              <span className="text-muted-foreground text-xs">Select skills…</span>
            ) : (
              values.map((name) => (
                <Badge
                  key={name}
                  variant="outline"
                  className="h-5 max-w-40 gap-1 pr-1 pl-1.5 font-normal text-[11px]"
                  title={name}
                >
                  <span className="truncate">{name}</span>
                  <button
                    type="button"
                    className="rounded-sm text-muted-foreground hover:text-foreground"
                    aria-label={`Remove ${name}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      onChange(values.filter((item) => item !== name));
                    }}
                  >
                    <XIcon className="size-2.5" />
                  </button>
                </Badge>
              ))
            )}
          </span>
          <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
        </PopoverTrigger>
        <PopoverContent
          align="start"
          sideOffset={4}
          className="flex max-h-80 w-[min(20rem,calc(100vw-2rem))] flex-col overflow-hidden p-2"
          data-testid="wf-node-agent-skills-popover"
        >
          <div className="relative shrink-0">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search skills…"
              aria-label="Search skills"
              className="h-7 pl-8 text-xs"
              autoFocus
            />
          </div>
          {values.length > 0 ? (
            <div className="flex justify-end px-1 pt-1">
              <button
                type="button"
                className="text-[11px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                onClick={() => onChange([])}
              >
                Clear selection
              </button>
            </div>
          ) : null}
          {error ? (
            <p className="p-2 text-destructive text-xs">Could not load skills for this agent.</p>
          ) : null}
          {pending ? (
            <div className="flex items-center gap-2 p-2 text-muted-foreground text-xs">
              <Spinner className="size-3" />
              Loading…
            </div>
          ) : null}
          {!pending && !error && filtered.length === 0 ? (
            <p className="p-2 text-muted-foreground text-xs">
              {merged.length === 0 ? emptyText : `No matches for “${query.trim()}”`}
            </p>
          ) : null}
          <div
            role="listbox"
            aria-multiselectable="true"
            aria-label="Skills"
            className="mt-1 flex min-h-0 flex-1 flex-col overflow-y-auto"
          >
            {filtered.map((name, index) => {
              const checkboxId = `${baseId}-skill-${index}`;
              const checked = values.includes(name);
              const outside = !catalog.has(name);
              return (
                <div
                  key={name}
                  className="flex items-center gap-2 rounded-md px-1.5 py-1 hover:bg-muted/50"
                >
                  <Checkbox
                    id={checkboxId}
                    checked={checked}
                    aria-label={name}
                    onCheckedChange={(value) => toggle(name, value === true)}
                  />
                  <label
                    htmlFor={checkboxId}
                    className="min-w-0 flex-1 cursor-pointer truncate text-xs"
                    title={name}
                  >
                    {name}
                  </label>
                  {outside ? (
                    <span className="shrink-0 text-[10px] text-muted-foreground">
                      not available
                    </span>
                  ) : null}
                </div>
              );
            })}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
