import type { HarnessModelInfo } from '@harnesys/contracts';
import { CheckIcon, ChevronsUpDownIcon, SearchIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';

function providerKeyOf(model: HarnessModelInfo): string {
  if (model.provider && model.provider.trim().length > 0) {
    return model.provider.trim();
  }
  const slash = model.id.indexOf('/');
  return slash > 0 ? model.id.slice(0, slash) : 'Models';
}

function providerDisplayOf(model: HarnessModelInfo, fallback: string): string {
  const label = model.providerLabel?.trim();
  return label && label.length > 0 ? label : fallback;
}

function modelDisplayName(model: HarnessModelInfo): string {
  const label = model.label.trim();
  if (label.length > 0 && label !== model.id) {
    return label;
  }
  const slash = model.id.lastIndexOf('/');
  return slash >= 0 && slash < model.id.length - 1 ? model.id.slice(slash + 1) : model.id;
}

function readableModelLabel(model: HarnessModelInfo): string {
  const provider = providerDisplayOf(model, providerKeyOf(model));
  return `${provider} / ${modelDisplayName(model)}`;
}

function matchesQuery(model: HarnessModelInfo, needle: string): boolean {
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
}

interface ModelSection {
  provider: string;
  providerLabel: string;
  items: Array<{ model: HarnessModelInfo; index: number }>;
}

function sectionsOf(filtered: HarnessModelInfo[]): ModelSection[] {
  const grouped = new Map<string, HarnessModelInfo[]>();
  for (const model of filtered) {
    const provider = providerKeyOf(model);
    const bucket = grouped.get(provider) ?? [];
    bucket.push(model);
    grouped.set(provider, bucket);
  }
  let cursor = 0;
  return [...grouped.entries()].map(([provider, providerModels]) => ({
    provider,
    providerLabel: providerDisplayOf(providerModels[0] ?? { id: '', label: '' }, provider),
    items: providerModels.map((model) => ({ model, index: cursor++ })),
  }));
}

export interface HarnessModelComboboxProps {
  options: readonly HarnessModelInfo[];
  value: string;
  disabled?: boolean;
  testId?: string;
  onChange: (id: string) => void;
}

export function HarnessModelCombobox({
  options,
  value,
  disabled,
  testId = 'agent-engine-model',
  onChange,
}: HarnessModelComboboxProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const listRef = useRef<HTMLDivElement | null>(null);
  const selected = options.find((item) => item.id === value) ?? null;
  const needle = query.trim().toLowerCase();
  const filtered = options.filter((model) => matchesQuery(model, needle));
  const sections = sectionsOf(filtered);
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

  let triggerLabel = 'CLI default';
  if (value.length > 0) {
    triggerLabel = selected ? readableModelLabel(selected) : `${value} (current)`;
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
            aria-label="Harness model"
            title={triggerLabel}
            data-testid={testId}
          />
        }
      >
        <span
          className={cn(
            'min-w-0 flex-1 whitespace-nowrap text-left text-xs leading-snug',
            value.length > 0 ? 'text-foreground' : 'text-muted-foreground',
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
            aria-label="Search harness models"
            className="pl-8"
            autoFocus
          />
        </div>
        <button
          type="button"
          onClick={() => pick('')}
          className="mt-2 flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left text-xs leading-snug hover:bg-muted/60"
        >
          <span className="min-w-0 flex-1">
            <span className="font-medium">Use CLI default</span>
            <span className="block text-[10px] text-muted-foreground">
              No model override — the CLI's own model and credentials
            </span>
          </span>
          {value === '' ? <CheckIcon className="mt-0.5 size-3.5 shrink-0 text-status-ok" /> : null}
        </button>
        <div
          ref={listRef}
          className="mt-1 max-h-80 min-h-0 flex-1 overflow-y-auto"
          role="listbox"
          aria-label="Harness models"
        >
          {flat.length === 0 ? (
            <p className="px-2 py-3 text-muted-foreground text-xs">
              {options.length === 0
                ? 'No models reported by this driver.'
                : `No models match “${query}”.`}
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
                          {model.default === true ? ' · default' : ''}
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
