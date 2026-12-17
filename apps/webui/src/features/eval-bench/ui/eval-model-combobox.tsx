import { CheckIcon, ChevronsUpDownIcon, SearchIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';

function providerOf(id: string, provider?: string): string {
  if (provider && provider.trim().length > 0) {
    return provider;
  }
  const slash = id.indexOf('/');
  return slash > 0 ? id.slice(0, slash) : 'Models';
}

export interface ModelOption {
  id: string;
  label: string;
  provider?: string;
  providerLabel?: string;
}

function providerKeyOf(model: ModelOption): string {
  return providerOf(model.id, model.provider);
}

function providerDisplayOf(model: ModelOption, fallbackProvider: string): string {
  const label = model.providerLabel?.trim();
  return label && label.length > 0 ? label : fallbackProvider;
}

function modelDisplayName(model: ModelOption): string {
  const label = model.label.trim();
  if (label.length === 0) {
    return model.id;
  }
  if (label === model.id && label.includes('/')) {
    return label.slice(label.lastIndexOf('/') + 1);
  }
  if (label.includes('/') && label === model.id) {
    return label.slice(label.lastIndexOf('/') + 1);
  }
  return label;
}

function readableModelLabel(model: ModelOption): string {
  const provider = providerDisplayOf(model, providerKeyOf(model));
  return `${provider} / ${modelDisplayName(model)}`;
}

export function SearchableModelCombobox({
  options,
  value,
  placeholder,
  ariaLabel,
  testId,
  disabled,
  onChange,
}: {
  options: readonly ModelOption[];
  value: string;
  placeholder: string;
  ariaLabel: string;
  testId: string;
  disabled?: boolean;
  onChange: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const listRef = useRef<HTMLDivElement | null>(null);
  const selected = options.find((item) => item.id === value) ?? null;
  const valueMissing = value.length > 0 && selected === null;
  const needle = query.trim().toLowerCase();
  const filtered = options.filter((model) => {
    if (needle.length === 0) {
      return true;
    }
    const providerKey = providerKeyOf(model);
    const providerDisplay = providerDisplayOf(model, providerKey);
    return (
      model.label.toLowerCase().includes(needle) ||
      model.id.toLowerCase().includes(needle) ||
      providerKey.toLowerCase().includes(needle) ||
      providerDisplay.toLowerCase().includes(needle) ||
      modelDisplayName(model).toLowerCase().includes(needle)
    );
  });
  const grouped = new Map<string, ModelOption[]>();
  for (const model of filtered) {
    const provider = providerKeyOf(model);
    const bucket = grouped.get(provider) ?? [];
    bucket.push(model);
    grouped.set(provider, bucket);
  }
  let cursor = 0;
  const sections = [...grouped.entries()].map(([provider, providerModels]) => ({
    provider,
    providerLabel: providerDisplayOf(providerModels[0] ?? { id: '', label: '' }, provider),
    items: providerModels.map((model) => ({ model, index: cursor++ })),
  }));
  const flat = sections.flatMap((section) => section.items.map((entry) => entry.model));
  const activeModel = flat[activeIndex] ?? flat[0] ?? null;

  // biome-ignore lint/correctness/useExhaustiveDependencies: activeIndex and query drive the active DOM node.
  useEffect(() => {
    if (!open) {
      return;
    }
    const active = listRef.current?.querySelector('[data-active="true"]');
    active?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open, query]);

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    setQuery('');
    if (next) {
      const index = options.findIndex((item) => item.id === value);
      setActiveIndex(index >= 0 ? index : 0);
    }
  };

  const pick = (id: string) => {
    onChange(id);
    setOpen(false);
    setQuery('');
  };

  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (flat.length > 0) {
        setActiveIndex((current) => (current + 1) % flat.length);
      }
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (flat.length > 0) {
        setActiveIndex((current) => (current - 1 + flat.length) % flat.length);
      }
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (activeModel) {
        pick(activeModel.id);
      }
      return;
    }
    if (event.key === 'Home') {
      event.preventDefault();
      setActiveIndex(0);
      return;
    }
    if (event.key === 'End') {
      event.preventDefault();
      setActiveIndex(Math.max(0, flat.length - 1));
    }
  };

  let triggerLabel = placeholder;
  if (selected) {
    triggerLabel = readableModelLabel(selected);
  } else if (valueMissing) {
    triggerLabel = `${value} (not in catalog)`;
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled}
            className="h-auto min-h-7 w-full justify-between gap-2 py-1 text-left font-normal"
            aria-label={ariaLabel}
            title={triggerLabel}
            data-testid={testId}
          />
        }
      >
        <span
          className={cn(
            'min-w-0 flex-1 whitespace-nowrap text-left text-xs leading-snug',
            selected || valueMissing ? 'text-foreground' : 'text-muted-foreground',
          )}
        >
          {triggerLabel}
        </span>
        <ChevronsUpDownIcon className="size-4 shrink-0 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={4}
        className="flex max-h-[min(34rem,80vh)] w-[min(30rem,calc(100vw-2rem))] flex-col overflow-hidden p-2"
        data-testid={`${testId}-popover`}
      >
        <div className="relative shrink-0">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleSearchKeyDown}
            placeholder="Search providers or models"
            aria-label="Search models"
            className="pl-8"
            autoFocus
          />
        </div>
        <div
          ref={listRef}
          className="mt-2 max-h-80 min-h-0 flex-1 overflow-y-auto"
          role="listbox"
          aria-label={ariaLabel}
        >
          {flat.length === 0 ? (
            <p className="px-2 py-3 text-muted-foreground text-xs">
              {options.length === 0 ? 'No models available.' : `No models match “${query}”.`}
            </p>
          ) : (
            sections.map((section) => (
              <div key={section.provider} className="pb-1 last:pb-0">
                <div className="flex items-center justify-between px-2 py-1 font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
                  <span className="break-words">{section.providerLabel}</span>
                  <span className="font-mono normal-case tabular-nums">{section.items.length}</span>
                </div>
                {section.items.map(({ model, index }) => {
                  const active = index === activeIndex;
                  const isSelected = model.id === value;
                  return (
                    <button
                      key={`${section.provider}:${model.id}`}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      data-active={active}
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => pick(model.id)}
                      className={cn(
                        'flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left text-xs leading-snug',
                        active ? 'bg-accent text-accent-foreground' : 'hover:bg-muted/60',
                      )}
                    >
                      <span className="min-w-0 flex-1 whitespace-normal break-words">
                        <span className="font-medium">{modelDisplayName(model)}</span>
                        <span className="block text-[10px] text-muted-foreground">
                          {section.providerLabel}
                        </span>
                      </span>
                      {isSelected ? (
                        <CheckIcon className="mt-0.5 size-3.5 shrink-0 text-status-ok" />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function CodexModelCombobox({
  value,
  catalogModels,
  disabled,
  onChange,
}: {
  value: string;
  catalogModels: Array<{ id: string; label: string; provider?: string; providerLabel?: string }>;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const options: ModelOption[] = catalogModels;
  return (
    <SearchableModelCombobox
      options={options}
      value={value}
      placeholder="Select a Codex model"
      ariaLabel="Codex model"
      testId="eval-codex-model-select"
      disabled={disabled}
      onChange={onChange}
    />
  );
}
