import {
  CalendarIcon,
  ChevronsUpDownIcon,
  DownloadIcon,
  RotateCwIcon,
  UsersIcon,
  XIcon,
} from 'lucide-react';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { Input } from '@/shared/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';
import { ToggleGroup, ToggleGroupItem } from '@/shared/ui/toggle-group';
import type { UsageRangePreset } from '../model/usage-filters';
import { USAGE_RANGE_PRESETS } from '../model/usage-filters';

export function UsageToolbar({
  preset,
  setPreset,
  customFrom,
  customTo,
  setCustomRange,
  agents,
  agentOptions,
  agentNames,
  toggleAgent,
  clearAgents,
  timeZone,
  onRefresh,
  onExport,
  canExport,
}: {
  preset: UsageRangePreset | 'custom';
  setPreset: (preset: UsageRangePreset | 'custom') => void;
  customFrom: string;
  customTo: string;
  setCustomRange: (from: string, to: string) => void;
  agents: string[];
  agentOptions: string[];
  agentNames: Record<string, string>;
  toggleAgent: (agentId: string) => void;
  clearAgents: () => void;
  timeZone: string;
  onRefresh: () => void;
  onExport: () => void;
  canExport: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup
          variant="segment"
          value={[String(preset)]}
          onValueChange={(next) => {
            const picked = next[0];
            if (picked === undefined) {
              return;
            }
            if (picked === 'custom') {
              setPreset('custom');
              return;
            }
            const found = USAGE_RANGE_PRESETS.find((option) => String(option) === picked);
            if (found !== undefined) {
              setPreset(found);
            }
          }}
          data-testid="usage-range-toggle"
        >
          {USAGE_RANGE_PRESETS.map((option) => (
            <ToggleGroupItem key={option} value={String(option)}>
              {option}d
            </ToggleGroupItem>
          ))}
          <ToggleGroupItem value="custom">Custom</ToggleGroupItem>
        </ToggleGroup>
        <Popover>
          <PopoverTrigger
            render={
              <Button variant="outline" size="sm" className="gap-1.5">
                <CalendarIcon className="size-3.5" />
                {preset === 'custom' ? `${customFrom} – ${customTo}` : 'Custom range'}
              </Button>
            }
          />
          <PopoverContent align="start" className="w-auto p-3">
            <div className="flex flex-wrap items-center gap-2">
              <Input
                type="date"
                aria-label="Range start"
                className="w-36"
                value={customFrom}
                onChange={(event) => {
                  if (event.target.value) {
                    setCustomRange(event.target.value, customTo);
                  }
                }}
              />
              <span className="text-muted-foreground text-sm">to</span>
              <Input
                type="date"
                aria-label="Range end"
                className="w-36"
                value={customTo}
                onChange={(event) => {
                  if (event.target.value) {
                    setCustomRange(customFrom, event.target.value);
                  }
                }}
              />
            </div>
          </PopoverContent>
        </Popover>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-muted-foreground text-xs">{timeZone}</span>
        <AgentFilter
          options={agentOptions}
          agentNames={agentNames}
          selected={agents}
          onToggle={toggleAgent}
          onClear={clearAgents}
        />
        <Button variant="outline" size="sm" onClick={onRefresh} className="gap-1.5">
          <RotateCwIcon className="size-3.5" />
          Refresh
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={onExport}
          disabled={!canExport}
          className="gap-1.5"
          title="Download totals, trend, models, and members as CSV"
        >
          <DownloadIcon className="size-3.5" />
          CSV
        </Button>
      </div>
    </div>
  );
}

function AgentFilter({
  options,
  agentNames,
  selected,
  onToggle,
  onClear,
}: {
  options: string[];
  agentNames: Record<string, string>;
  selected: string[];
  onToggle: (agentId: string) => void;
  onClear: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="inline-flex h-8 items-center gap-1.5 rounded-md border border-input bg-background px-3 font-medium text-sm shadow-xs outline-none hover:bg-muted disabled:opacity-50">
        <UsersIcon className="size-3.5 text-muted-foreground" />
        {selected.length === 0 ? 'All agents' : `${selected.length} selected`}
        <ChevronsUpDownIcon className="size-3 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-72 w-56 overflow-y-auto">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Agents</DropdownMenuLabel>
          {options.length === 0 ? (
            <DropdownMenuItem disabled>No agents</DropdownMenuItem>
          ) : (
            options.map((agentId) => (
              <DropdownMenuCheckboxItem
                key={agentId}
                checked={selected.includes(agentId)}
                onCheckedChange={() => onToggle(agentId)}
                onSelect={(event) => event.preventDefault()}
              >
                <span className="text-xs">{agentNames[agentId] ?? agentId.slice(0, 8)}</span>
              </DropdownMenuCheckboxItem>
            ))
          )}
        </DropdownMenuGroup>
        {selected.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onClear}>
              <XIcon className="size-3" />
              Reset to all
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
