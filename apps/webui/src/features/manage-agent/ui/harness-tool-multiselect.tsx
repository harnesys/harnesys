import { SearchIcon, TriangleAlertIcon, XIcon } from 'lucide-react';
import { useState } from 'react';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { Input } from '@/shared/ui/input';

export interface HarnessToolOption {
  id: string;
  label?: string;
  description?: string;
  group?: string;
  deferred?: boolean;
  disabled?: boolean;
  badge?: string;
  warning?: string;
}

export function HarnessToolMultiselect({
  options,
  value,
  onChange,
  hint,
  emptyHint,
  disabled,
  testId,
  ariaLabel,
}: {
  options: readonly HarnessToolOption[];
  value: readonly string[];
  onChange: (next: string[]) => void;
  hint?: string | null;
  emptyHint?: string;
  disabled?: boolean;
  testId?: string;
  ariaLabel: string;
}) {
  const [query, setQuery] = useState('');
  const selected = new Set(value);
  const known = new Set(options.map((option) => option.id));
  const unknown = value.filter((name) => !known.has(name));
  const needle = query.trim().toLowerCase();
  const visible = options.filter((option) => {
    if (needle.length === 0) {
      return true;
    }
    return (
      option.id.toLowerCase().includes(needle) ||
      (option.label ?? '').toLowerCase().includes(needle) ||
      (option.description ?? '').toLowerCase().includes(needle) ||
      (option.group ?? '').toLowerCase().includes(needle)
    );
  });
  const toggle = (id: string) => {
    onChange(selected.has(id) ? value.filter((item) => item !== id) : [...value, id]);
  };
  return (
    <div className="flex flex-col gap-1.5" data-testid={testId}>
      {hint ? <p className="text-muted-foreground text-xs leading-snug">{hint}</p> : null}
      <div className="relative">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-2 size-3 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search tools"
          aria-label={`Search ${ariaLabel}`}
          className="h-8 pl-7 text-xs"
          disabled={disabled || options.length === 0}
        />
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
          {value.length} selected · {options.length} available
        </span>
        {value.length > 0 ? (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="h-5 px-1.5 text-[10px]"
            disabled={disabled}
            onClick={() => onChange([])}
          >
            Clear
          </Button>
        ) : null}
      </div>
      {options.length === 0 && emptyHint ? (
        <p className="rounded-md border border-dashed px-2 py-1.5 text-muted-foreground text-xs leading-snug">
          {emptyHint}
        </p>
      ) : null}
      {visible.length > 0 ? (
        <div
          className="max-h-48 overflow-y-auto rounded-md border border-border/60"
          role="listbox"
          aria-label={ariaLabel}
          aria-multiselectable="true"
        >
          {visible.map((option) => {
            const id = `${testId ?? ariaLabel}-${option.id}`.replace(/[^a-zA-Z0-9_-]/g, '-');
            const checked = selected.has(option.id);
            return (
              <div
                key={option.id}
                className={cn(
                  'flex items-start gap-2 border-border/40 border-b px-2 py-1.5 last:border-b-0',
                  option.disabled ? 'opacity-70' : 'hover:bg-muted/40',
                )}
              >
                <Checkbox
                  id={id}
                  className="mt-0.5"
                  checked={checked || option.disabled === true}
                  disabled={disabled || option.disabled === true}
                  onCheckedChange={() => toggle(option.id)}
                />
                <label
                  htmlFor={id}
                  className={cn(
                    'flex min-w-0 flex-1 flex-col',
                    option.disabled === true ? 'cursor-default' : 'cursor-pointer',
                  )}
                >
                  <span className="flex flex-wrap items-center gap-1">
                    <span className="break-all font-mono text-[11px]">
                      {option.label ?? option.id}
                    </span>
                    {option.badge ? (
                      <span className="rounded border border-border/60 px-1 text-[9px] text-muted-foreground">
                        {option.badge}
                      </span>
                    ) : null}
                    {option.warning ? (
                      <span className="inline-flex items-center gap-0.5 rounded bg-status-warn/10 px-1 py-0.5 text-[9px] text-status-warn">
                        <TriangleAlertIcon className="size-2.5" />
                        {option.warning}
                      </span>
                    ) : null}
                  </span>
                  {option.description ? (
                    <span className="line-clamp-2 text-[10px] text-muted-foreground leading-snug">
                      {option.description}
                    </span>
                  ) : null}
                </label>
              </div>
            );
          })}
        </div>
      ) : null}
      {options.length > 0 && visible.length === 0 ? (
        <p className="text-muted-foreground text-xs">No matching tools.</p>
      ) : null}
      {unknown.length > 0 ? (
        <div className="flex flex-col gap-1">
          <p className="text-[10px] text-status-warn leading-snug">
            Not in the available list (kept until removed)
          </p>
          <ul className="flex flex-wrap gap-1">
            {unknown.map((name) => (
              <li
                key={name}
                className="flex items-center gap-1 rounded-md border border-status-warn/40 px-1.5 py-0.5 font-mono text-[10px]"
              >
                {name}
                <button
                  type="button"
                  aria-label={`Remove ${name}`}
                  disabled={disabled}
                  className="text-muted-foreground hover:text-foreground"
                  onClick={() => onChange(value.filter((item) => item !== name))}
                >
                  <XIcon className="size-3" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
