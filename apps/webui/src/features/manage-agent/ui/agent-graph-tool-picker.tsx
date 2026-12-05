import { SearchIcon, XIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { cn } from '@/shared/lib/utils';
import { RowChip } from '@/shared/ui/capability-rows';
import { Checkbox } from '@/shared/ui/checkbox';
import type { GraphAgentTool, GraphAgentToolsStatus } from '../model/agent-graph-node-tools';
import { GraphInput } from './agent-graph-input';
import { useGraphAgentToolsContext } from './use-graph-agent-tools';

export function AgentToolPicker({
  value,
  onChange,
  testId,
}: {
  value: readonly string[];
  onChange: (names: string[]) => void;
  testId: string;
}) {
  const agent = useGraphAgentToolsContext();
  if (agent.status === 'unsaved' || agent.status === 'unavailable') {
    return <ToolNamesInput value={value} onChange={onChange} />;
  }
  return (
    <ToolChecklist
      tools={agent.tools}
      status={agent.status}
      value={value}
      onChange={onChange}
      testId={testId}
    />
  );
}

export function ToolNamesInput({
  id,
  ariaLabel,
  value,
  onChange,
  placeholder = 'tool names, separated by commas',
}: {
  id?: string;
  ariaLabel?: string;
  value: readonly string[];
  onChange: (names: string[]) => void;
  placeholder?: string;
}) {
  const { status } = useGraphAgentToolsContext();
  return (
    <div className="flex flex-col gap-1">
      <GraphInput
        id={id}
        aria-label={ariaLabel}
        className="font-mono"
        value={value.join(', ')}
        placeholder={placeholder}
        onChange={(event) => onChange(splitToolNames(event.target.value))}
      />
      <p className="text-[10px] text-muted-foreground leading-snug">
        {status === 'unsaved'
          ? 'Save the agent to pick from the tools it actually has.'
          : 'Could not load this agent’s tools. Names are not checked.'}
      </p>
    </div>
  );
}

function splitToolNames(raw: string): string[] {
  return raw
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

function ToolChecklist({
  tools,
  status,
  value,
  onChange,
  testId,
}: {
  tools: GraphAgentTool[];
  status: GraphAgentToolsStatus;
  value: readonly string[];
  onChange: (names: string[]) => void;
  testId: string;
}) {
  const [search, setSearch] = useState('');
  const selected = new Set(value);
  const known = new Set(tools.map((tool) => tool.name));
  const unknown = value.filter((name) => !known.has(name));
  const query = search.trim().toLowerCase();
  const visible = tools.filter(
    (tool) =>
      query === '' ||
      tool.name.toLowerCase().includes(query) ||
      tool.description.toLowerCase().includes(query),
  );
  const toggle = (name: string, enabled: boolean) =>
    onChange(enabled ? [...value, name] : value.filter((item) => item !== name));
  return (
    <div className="flex flex-col gap-1.5" data-testid={testId}>
      <div className="relative">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-2 size-3 -translate-y-1/2 text-muted-foreground" />
        <GraphInput
          aria-label="Search tools"
          placeholder="Search tools"
          className="pl-6 text-[11px]"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>
      <p className="font-mono text-[10px] text-muted-foreground tabular-nums">
        {value.length} selected
      </p>
      {status === 'pending' ? (
        <p className="text-[11px] text-muted-foreground leading-snug">Loading the agent’s tools…</p>
      ) : null}
      {status === 'ready' && tools.length === 0 ? (
        <p className="text-[11px] text-muted-foreground leading-snug">
          The agent has no tools. Enable a tool in Capabilities → Tools.
        </p>
      ) : null}
      {visible.length > 0 ? (
        <ul className="max-h-52 overflow-y-auto rounded-md border border-border/60">
          {visible.map((tool) => (
            <ToolOption
              key={tool.name}
              tool={tool}
              checked={selected.has(tool.name)}
              onToggle={toggle}
            />
          ))}
        </ul>
      ) : null}
      {visible.length === 0 && tools.length > 0 ? (
        <p className="text-[11px] text-muted-foreground leading-snug">No matching tools.</p>
      ) : null}
      {unknown.length > 0 ? (
        <div className="flex flex-col gap-1">
          <p className="text-[10px] text-amber-400 leading-snug">Not available to this agent</p>
          <ul className="flex flex-wrap gap-1">
            {unknown.map((name) => (
              <li
                key={name}
                className="flex items-center gap-1 rounded-md border border-amber-400/40 px-1.5 py-0.5 font-mono text-[10px]"
                data-testid={`${testId}-unknown-${name}`}
              >
                {name}
                <button
                  type="button"
                  aria-label={`Remove ${name}`}
                  className="text-muted-foreground hover:text-foreground"
                  onClick={() => toggle(name, false)}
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

function ToolOption({
  tool,
  checked,
  onToggle,
}: {
  tool: GraphAgentTool;
  checked: boolean;
  onToggle: (name: string, enabled: boolean) => void;
}) {
  const id = useId();
  return (
    <li className="flex items-start gap-2 px-1.5 py-1">
      <Checkbox
        id={id}
        className="mt-0.5"
        checked={checked}
        disabled={!tool.callable}
        onCheckedChange={(value) => onToggle(tool.name, Boolean(value))}
      />
      <label htmlFor={id} className="flex min-w-0 flex-1 cursor-pointer flex-col">
        <span className="flex items-center gap-1">
          <span className="truncate font-mono text-[11px]" title={tool.source}>
            {tool.name}
          </span>
          {tool.deferred ? <RowChip tone="info">deferred</RowChip> : null}
        </span>
        <span
          className={cn(
            'line-clamp-2 text-[10px] leading-snug',
            tool.callable ? 'text-muted-foreground' : 'text-amber-400',
          )}
        >
          {tool.callable ? tool.description : tool.unavailableReason}
        </span>
      </label>
    </li>
  );
}
