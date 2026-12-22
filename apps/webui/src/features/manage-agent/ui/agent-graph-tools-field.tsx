import type { Node } from 'harnesys';
import { Field, FieldDescription, FieldLabel } from '@/shared/ui/field';
import { ToggleGroup, ToggleGroupItem } from '@/shared/ui/toggle-group';
import { fieldHelp } from '../model/agent-graph-help';
import {
  type GraphAgentTool,
  type GraphAgentTools,
  type ToolSetDrift,
  toolSetDrift,
  toolSetForMode,
  toolSetMode,
  withNodeTools,
} from '../model/agent-graph-node-tools';
import { AgentToolPicker, ToolNamesInput } from './agent-graph-tool-picker';
import { useGraphAgentToolsContext } from './use-graph-agent-tools';

type GenerateNode = Extract<Node, { type: 'llm:generate' }>;

export function GraphToolsField({
  node,
  onChange,
}: {
  node: GenerateNode;
  onChange: (node: Node) => void;
}) {
  const agent = useGraphAgentToolsContext();
  const fallback = agent.status === 'unsaved' || agent.status === 'unavailable';
  return (
    <Field>
      <FieldLabel htmlFor={fallback ? 'graph-llm-tools' : undefined}>Tools</FieldLabel>
      {fallback ? (
        <ToolNamesInput
          id="graph-llm-tools"
          placeholder="empty = all tools"
          value={node.tools ?? []}
          onChange={(names) =>
            onChange(withNodeTools(node, names.length === 0 ? undefined : names))
          }
        />
      ) : (
        <ToolSetControl
          tools={node.tools}
          onChange={(tools) => onChange(withNodeTools(node, tools))}
        />
      )}
      <FieldDescription className="text-[10px] leading-snug">
        {fieldHelp('llm:generate', 'tools')}
      </FieldDescription>
    </Field>
  );
}

export function ToolSetControl({
  tools,
  onChange,
  testId = 'graph-llm-tools-mode',
  pickerTestId = 'graph-llm-tools-picker',
}: {
  tools: readonly string[] | undefined;
  onChange: (tools: string[] | undefined) => void;
  testId?: string;
  pickerTestId?: string;
}) {
  const agent = useGraphAgentToolsContext();
  const mode = toolSetMode(tools);
  const drift = agent.status === 'ready' ? toolSetDrift(tools, agent.tools) : undefined;
  return (
    <div className="flex flex-col gap-1.5" data-testid={testId}>
      <ToggleGroup
        variant="segment"
        size="sm"
        aria-label="Tools"
        value={[mode]}
        onValueChange={(next) => {
          const item = next[0];
          if (item === 'all' || item === 'selected' || item === 'none') {
            onChange(toolSetForMode(tools, item, callableNames(agent.tools)));
          }
        }}
      >
        <ToggleGroupItem value="all">All agent tools</ToggleGroupItem>
        <ToggleGroupItem value="selected">Selected</ToggleGroupItem>
        <ToggleGroupItem value="none">None</ToggleGroupItem>
      </ToggleGroup>
      {mode === 'all' ? (
        <p className="text-[11px] text-muted-foreground leading-snug">{allToolsSummary(agent)}</p>
      ) : null}
      {mode === 'selected' ? (
        <AgentToolPicker testId={pickerTestId} value={tools ?? []} onChange={onChange} />
      ) : null}
      {mode === 'none' ? (
        <p className="text-[11px] text-muted-foreground leading-snug">
          The model gets no tools from this node.
        </p>
      ) : null}
      {drift ? <CacheHint drift={drift} /> : null}
    </div>
  );
}

function callableNames(tools: readonly GraphAgentTool[]): string[] {
  return tools.filter((tool) => tool.callable).map((tool) => tool.name);
}

function allToolsSummary(agent: GraphAgentTools): string {
  if (agent.status === 'pending') {
    return 'Loading the agent’s tools…';
  }
  if (agent.status === 'unsaved') {
    return 'Save the agent to see the tools it has. Switch to Selected to enter tool names.';
  }
  if (agent.status === 'unavailable') {
    return 'Could not load the agent’s tools. Switch to Selected to enter tool names.';
  }
  const count = callableNames(agent.tools).length;
  if (count === 0) {
    return 'The agent has no callable tools. Enable a tool in Capabilities → Tools.';
  }
  return `All ${count} tool${count === 1 ? '' : 's'} the agent has`;
}

function CacheHint({ drift }: { drift: ToolSetDrift }) {
  return (
    <p
      className="text-[10px] text-muted-foreground leading-snug"
      data-testid="graph-llm-tools-cache"
    >
      {drift.sameAsAgent
        ? 'Same tools as the agent: safe for provider prompt caching.'
        : `Differs from the agent’s tools by ${drift.differsBy}. A step on this node resets the provider prompt cache.`}
    </p>
  );
}
