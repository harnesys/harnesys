import { useQuery } from '@tanstack/react-query';
import { CheckIcon, ChevronsUpDownIcon, PlusIcon, SearchIcon, XIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { getActiveOrgId } from '@/shared/api/active-org';
import { orgToolsQuery } from '@/shared/api/org-capabilities';
import { useChatPreferences } from '@/shared/lib/chat-preferences';
import {
  TOOL_DISPLAY_LABELS,
  TOOL_DISPLAY_MODES,
  type ToolDisplayMode,
} from '@/shared/lib/tool-display';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { SettingsField, SettingsSection } from '@/shared/ui/settings-kit';
import { Spinner } from '@/shared/ui/spinner';

const MODE_ITEMS = TOOL_DISPLAY_MODES.map((value) => ({
  value,
  label: TOOL_DISPLAY_LABELS[value],
}));

interface ToolOption {
  name: string;
  description?: string;
  group?: string;
}

function SearchableToolSelect({
  value,
  options,
  pending,
  onChange,
}: {
  value: string;
  options: readonly ToolOption[];
  pending: boolean;
  onChange: (name: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const listRef = useRef<HTMLDivElement | null>(null);
  const needle = query.trim().toLowerCase();
  const filtered = options.filter((tool) => {
    if (needle.length === 0) {
      return true;
    }
    return (
      tool.name.toLowerCase().includes(needle) ||
      (tool.description?.toLowerCase().includes(needle) ?? false) ||
      (tool.group?.toLowerCase().includes(needle) ?? false)
    );
  });
  const customName = query.trim();
  const showCustom =
    customName.length > 0 &&
    !options.some((tool) => tool.name.toLowerCase() === customName.toLowerCase());
  const candidates = showCustom
    ? [...filtered, { name: customName, description: 'Use custom tool name' }]
    : filtered;
  const active = candidates[activeIndex] ?? candidates[0] ?? null;

  // biome-ignore lint/correctness/useExhaustiveDependencies: activeIndex and query drive the active DOM node.
  useEffect(() => {
    if (!open) {
      return;
    }
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open, query]);

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    setQuery('');
    setActiveIndex(0);
  };

  const pick = (name: string) => {
    onChange(name);
    setOpen(false);
    setQuery('');
  };

  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (candidates.length > 0) {
        setActiveIndex((current) => (current + 1) % candidates.length);
      }
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (candidates.length > 0) {
        setActiveIndex((current) => (current - 1 + candidates.length) % candidates.length);
      }
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (active) {
        pick(active.name);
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
      setActiveIndex(Math.max(0, candidates.length - 1));
    }
  };

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 min-w-0 flex-1 justify-between gap-2 px-2 font-normal"
            aria-label="Tool"
            title={value || 'Select a tool'}
          />
        }
      >
        <span
          className={cn(
            'min-w-0 flex-1 truncate text-left font-mono text-xs',
            value.length === 0 && 'font-sans text-muted-foreground',
          )}
        >
          {value || 'Select a tool'}
        </span>
        <ChevronsUpDownIcon className="size-4 shrink-0 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={4}
        className="flex max-h-80 w-[min(28rem,calc(100vw-2rem))] flex-col overflow-hidden p-2"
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
            placeholder="Search tools"
            aria-label="Search tools"
            className="pl-8"
            autoFocus
          />
        </div>
        {pending ? (
          <div className="flex items-center gap-2 p-2 text-muted-foreground text-xs">
            <Spinner className="size-3" />
            Loading tools…
          </div>
        ) : null}
        <div
          ref={listRef}
          className="mt-2 max-h-64 min-h-0 flex-1 overflow-y-auto"
          role="listbox"
          aria-label="Tools"
        >
          {candidates.length === 0 ? (
            <p className="px-2 py-3 text-muted-foreground text-xs">
              {options.length === 0 ? 'No tools available.' : `No tools match “${query}”.`}
            </p>
          ) : (
            candidates.map((tool, index) => {
              const isActive = index === activeIndex;
              const isSelected = tool.name === value;
              return (
                <button
                  key={tool.name}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  data-active={isActive}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => pick(tool.name)}
                  className={cn(
                    'flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left text-xs leading-snug',
                    isActive ? 'bg-accent text-accent-foreground' : 'hover:bg-muted/60',
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium font-mono">{tool.name}</span>
                    {tool.description || tool.group ? (
                      <span className="block truncate text-[10px] text-muted-foreground">
                        {[tool.group, tool.description].filter(Boolean).join(' · ')}
                      </span>
                    ) : null}
                  </span>
                  {isSelected ? (
                    <CheckIcon className="mt-0.5 size-3.5 shrink-0 text-status-ok" />
                  ) : null}
                </button>
              );
            })
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function ToolDisplaySettings() {
  const orgId = getActiveOrgId() ?? '';
  const toolsQuery = useQuery({ ...orgToolsQuery(orgId), enabled: Boolean(orgId) });
  const toolDisplay = useChatPreferences((state) => state.toolDisplay);
  const setToolDisplayRule = useChatPreferences((state) => state.setToolDisplayRule);
  const removeToolDisplayRule = useChatPreferences((state) => state.removeToolDisplayRule);
  const [selectedTool, setSelectedTool] = useState('');
  const [mode, setMode] = useState<ToolDisplayMode>('preview');
  const options: ToolOption[] = (toolsQuery.data?.tools ?? []).map((tool) => ({
    name: tool.name,
    description: tool.description,
    group: tool.group,
  }));
  const ruleNames = Object.keys(toolDisplay);
  for (const name of ruleNames) {
    if (!options.some((tool) => tool.name === name)) {
      options.push({ name, description: 'Configured rule' });
    }
  }
  const name = selectedTool.trim();
  const addRule = () => {
    if (name.length === 0) {
      return;
    }
    setToolDisplayRule(name, mode);
    setSelectedTool('');
  };
  return (
    <SettingsSection
      label="Tool display"
      description="Hidden omits the call, Preview keeps the compact line with a More toggle, and More opens the full output by default. Rules match the exact tool name; unlisted tools use Preview."
      testId="chat-tool-display-settings"
    >
      {Object.entries(toolDisplay).map(([ruleName, currentMode]) => (
        <SettingsField
          key={ruleName}
          label={<span className="font-mono text-xs">{ruleName}</span>}
          controlClassName="max-w-xs items-center"
        >
          <div className="flex items-center gap-1.5">
            <Select
              items={MODE_ITEMS}
              value={currentMode}
              onValueChange={(value) => {
                if (TOOL_DISPLAY_MODES.includes(value as ToolDisplayMode)) {
                  setToolDisplayRule(ruleName, value as ToolDisplayMode);
                }
              }}
            >
              <SelectTrigger size="sm" className="w-32" aria-label={`Display mode for ${ruleName}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                {MODE_ITEMS.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="text-muted-foreground hover:bg-transparent hover:text-foreground"
              aria-label={`Remove ${ruleName} display rule`}
              title="Remove rule"
              onClick={() => removeToolDisplayRule(ruleName)}
            >
              <XIcon className="size-3" />
            </Button>
          </div>
        </SettingsField>
      ))}
      <SettingsField
        label="Add rule"
        description={
          ruleNames.length === 0
            ? 'No custom rules yet; every tool uses Preview.'
            : 'Search by tool name, group, or description.'
        }
        controlClassName="max-w-md items-center"
      >
        <div className="flex w-full items-center gap-1.5">
          <SearchableToolSelect
            value={selectedTool}
            options={options}
            pending={toolsQuery.isPending && Boolean(orgId)}
            onChange={setSelectedTool}
          />
          <Select
            items={MODE_ITEMS}
            value={mode}
            onValueChange={(value) => {
              if (TOOL_DISPLAY_MODES.includes(value as ToolDisplayMode)) {
                setMode(value as ToolDisplayMode);
              }
            }}
          >
            <SelectTrigger size="sm" className="w-28" aria-label="Display mode for new rule">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              {MODE_ITEMS.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button type="button" size="sm" disabled={name.length === 0} onClick={addRule}>
            <PlusIcon className="size-3.5" />
            Add
          </Button>
        </div>
      </SettingsField>
    </SettingsSection>
  );
}
