import type { AgentNode } from '@harnesys/contracts';
import { type Agent, AgentRecordAvatar } from '@/entities/agent';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select';
import type { WorkflowAgentOption } from '../model/workflow-editor-types';
import { SchemaInspectorField } from './workflow-inspector-data-fields';
import { ExpressionInspectorField, InspectorField } from './workflow-inspector-fields';

export function AgentGeneralFields({
  node,
  agents,
  agent,
  onChange,
}: {
  node: AgentNode;
  agents: readonly WorkflowAgentOption[];
  agent: Agent | undefined;
  onChange: (node: AgentNode) => void;
}) {
  const known = agents.some((entry) => entry.id === node.agentId);
  const items = [
    ...agents.map((entry) => ({ value: entry.id, label: entry.name })),
    ...(known
      ? []
      : [{ value: node.agentId, label: `Unknown agent ${node.agentId.slice(0, 8)}…` }]),
  ];
  return (
    <div className="flex flex-col gap-2.5" data-testid="wf-node-agent-general">
      <InspectorField
        label="Agent"
        htmlFor="wf-node-agent-id"
        description="The agent definition this step runs. Its instructions, skills, MCP servers and dependencies apply."
      >
        <Select
          items={items}
          value={node.agentId}
          onValueChange={(next) => {
            if (typeof next === 'string') {
              onChange({ ...node, agentId: next });
            }
          }}
        >
          <SelectTrigger
            id="wf-node-agent-id"
            className="h-8 w-full text-xs"
            data-testid="wf-node-agent-id"
          >
            <SelectValue placeholder="Select agent" />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {items.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </InspectorField>
      {agent && agent.id === node.agentId ? (
        <div
          className="flex items-start gap-2 rounded-lg border border-border/60 bg-muted/25 px-2 py-2"
          data-testid="wf-node-agent-summary"
        >
          <AgentRecordAvatar agent={agent} size="md" className="size-7 rounded-lg text-[10px]" />
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium text-[11px] leading-tight">
              {agent.role || 'Agent'}
            </p>
            <p className="truncate pt-0.5 font-mono text-[10px] text-muted-foreground leading-snug">
              {agent.primaryModel
                ? `${agent.primaryModel.provider}/${agent.primaryModel.model}`
                : 'No default model set'}
              {agent.primaryModel?.effort ? ` · ${agent.primaryModel.effort}` : ''}
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function AgentPromptFields({
  node,
  variables,
  onChange,
}: {
  node: AgentNode;
  variables: readonly string[];
  onChange: (node: AgentNode) => void;
}) {
  return (
    <div className="flex flex-col gap-4" data-testid="wf-node-agent-prompt-section">
      <ExpressionInspectorField
        id="wf-node-agent-prompt"
        label="Prompt"
        value={node.prompt}
        multiline
        rows={7}
        variables={variables}
        description="Template rendered for this step. Available variables are listed below."
        onChange={(value) => onChange({ ...node, prompt: value })}
      />
      <SchemaInspectorField
        id="wf-node-agent-output-schema"
        label="Output schema"
        value={node.outputSchema}
        onChange={(value) => onChange({ ...node, outputSchema: value })}
      />
    </div>
  );
}
