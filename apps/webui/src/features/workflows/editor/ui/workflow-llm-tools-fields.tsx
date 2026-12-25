import { isForbiddenWorkflowToolName, type LlmNode } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { SearchIcon, XIcon } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { getActiveOrgId } from '@/shared/api/active-org';
import { orgToolsQuery } from '@/shared/api/org-capabilities';
import { Checkbox } from '@/shared/ui/checkbox';
import { Input } from '@/shared/ui/input';
import { InspectorSection } from './workflow-inspector-fields';

function withTools(node: LlmNode, names: string[]): LlmNode {
  if (names.length === 0) {
    const { tools: _tools, ...rest } = node;
    return rest as LlmNode;
  }
  return { ...node, tools: names };
}

function summarize(node: LlmNode, onChange: (node: LlmNode) => void, names: string[]): void {
  onChange(withTools(node, names));
}

function ToolRow({
  name,
  description,
  checked,
  onToggle,
}: {
  name: string;
  description: string;
  checked: boolean;
  onToggle: (enabled: boolean) => void;
}) {
  const id = useId();
  return (
    <li className="flex items-start gap-2 px-1.5 py-1">
      <Checkbox
        id={id}
        className="mt-0.5"
        checked={checked}
        onCheckedChange={(value) => onToggle(Boolean(value))}
      />
      <label htmlFor={id} className="flex min-w-0 flex-1 cursor-pointer flex-col">
        <span className="truncate font-mono text-[11px]">{name}</span>
        <span className="line-clamp-2 text-[10px] text-muted-foreground leading-snug">
          {description}
        </span>
      </label>
    </li>
  );
}

export function LlmToolsFields({
  node,
  orgId,
  onChange,
}: {
  node: LlmNode;
  orgId?: string;
  onChange: (node: LlmNode) => void;
}) {
  const activeOrgId = orgId ?? getActiveOrgId() ?? '';
  const query = useQuery({ ...orgToolsQuery(activeOrgId), enabled: Boolean(activeOrgId) });
  const [search, setSearch] = useState('');
  const tools = useMemo(
    () =>
      (query.data?.tools ?? [])
        .filter((tool) => !isForbiddenWorkflowToolName(tool.name))
        .sort((left, right) => left.name.localeCompare(right.name)),
    [query.data],
  );
  const selected = node.tools ?? [];
  const selectedSet = new Set(selected);
  const known = new Set(tools.map((tool) => tool.name));
  const unknown = selected.filter((name) => !known.has(name));
  const normalizedQuery = search.trim().toLowerCase();
  const visible = tools.filter(
    (tool) =>
      normalizedQuery === '' ||
      tool.name.toLowerCase().includes(normalizedQuery) ||
      tool.description.toLowerCase().includes(normalizedQuery),
  );
  const toggle = (name: string, enabled: boolean) => {
    summarize(
      node,
      onChange,
      enabled ? [...selected, name] : selected.filter((item) => item !== name),
    );
  };
  return (
    <div className="flex flex-col gap-4" data-testid="wf-node-llm-tools-section">
      <InspectorSection label="Tools" hint={`${selected.length} selected`}>
        <div className="flex flex-col gap-1.5" data-testid="wf-node-llm-tools">
          <div className="relative">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-2 size-3 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label="Search tools"
              placeholder="Search tools"
              className="h-7 pl-6 text-[11px]"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          {query.isPending ? (
            <p className="text-[11px] text-muted-foreground leading-snug">
              Loading the organization tool catalog…
            </p>
          ) : null}
          {query.isError ? (
            <p className="text-[11px] text-destructive leading-snug">
              Could not load the organization tool catalog.
            </p>
          ) : null}
          {!query.isPending && !query.isError && tools.length === 0 ? (
            <p className="text-[11px] text-muted-foreground leading-snug">
              No tools are available in this organization. Enable a pack or add-on tool in
              Capabilities → Tools.
            </p>
          ) : null}
          {visible.length > 0 ? (
            <ul className="max-h-60 overflow-y-auto rounded-md border border-border/60">
              {visible.map((tool) => (
                <ToolRow
                  key={tool.name}
                  name={tool.name}
                  description={tool.description}
                  checked={selectedSet.has(tool.name)}
                  onToggle={(enabled) => toggle(tool.name, enabled)}
                />
              ))}
            </ul>
          ) : null}
          {visible.length === 0 && tools.length > 0 && !query.isPending ? (
            <p className="text-[11px] text-muted-foreground leading-snug">No matching tools.</p>
          ) : null}
          {unknown.length > 0 ? (
            <div className="flex flex-col gap-1">
              <p className="text-[10px] text-amber-500 leading-snug">
                Not in the organization tool catalog
              </p>
              <ul className="flex flex-wrap gap-1">
                {unknown.map((name) => (
                  <li
                    key={name}
                    className="flex items-center gap-1 rounded-md border border-amber-500/40 px-1.5 py-0.5 font-mono text-[10px]"
                    data-testid={`wf-node-llm-tools-unknown-${name}`}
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
        <p className="px-0.5 text-[10px] text-muted-foreground leading-snug">
          Selected tools are offered to the model; it can call them for up to the max tool steps
          limit. Tool calls run with the workflow initiator&apos;s permissions, and workflow-control
          or interactive tools are never available.
        </p>
      </InspectorSection>
    </div>
  );
}
