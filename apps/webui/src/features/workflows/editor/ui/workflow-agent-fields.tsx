import type { AgentNode, WorkflowBudget } from '@harnesys/contracts';
import type { WorkflowAgentOption } from '../model/workflow-editor-types';
import { SchemaInspectorField, WorkspaceInspectorField } from './workflow-inspector-data-fields';
import {
  ExpressionInspectorField,
  ListTextInspectorField,
  NumberInspectorField,
  SelectInspectorField,
  TextInspectorField,
} from './workflow-inspector-fields';

function updateBudget(node: AgentNode, patch: Partial<WorkflowBudget>): WorkflowBudget {
  const current: WorkflowBudget = node.budget ?? { onExhaustion: 'error' };
  return { ...current, ...patch };
}

export function AgentFields({
  node,
  variables,
  agents,
  onChange,
}: {
  node: AgentNode;
  variables: readonly string[];
  agents: readonly WorkflowAgentOption[];
  onChange: (node: AgentNode) => void;
}) {
  const agentItems = agents.some((agent) => agent.id === node.agentId)
    ? agents.map((agent) => ({ value: agent.id, label: agent.name }))
    : [
        ...agents.map((agent) => ({ value: agent.id, label: agent.name })),
        { value: node.agentId, label: `Unknown agent ${node.agentId.slice(0, 8)}…` },
      ];
  const budget = node.budget ?? { onExhaustion: 'error' };
  return (
    <div className="flex flex-col gap-2.5">
      <ExpressionInspectorField
        id="wf-node-agent-prompt"
        label="Prompt"
        value={node.prompt}
        multiline
        rows={4}
        variables={variables}
        onChange={(value) => onChange({ ...node, prompt: value })}
      />
      <SelectInspectorField
        id="wf-node-agent-id"
        label="Agent"
        value={node.agentId}
        items={agentItems}
        onChange={(value) => onChange({ ...node, agentId: value })}
      />
      <TextInspectorField
        id="wf-node-agent-model"
        label="Model override"
        value={node.model ?? ''}
        placeholder="provider/model"
        mono
        onChange={(value) =>
          onChange({ ...node, ...(value.trim().length === 0 ? {} : { model: value }) })
        }
      />
      <TextInspectorField
        id="wf-node-agent-effort"
        label="Effort"
        value={node.effort ?? ''}
        placeholder="low / medium / high"
        onChange={(value) =>
          onChange({ ...node, ...(value.trim().length === 0 ? {} : { effort: value }) })
        }
      />
      <ListTextInspectorField
        id="wf-node-agent-tools"
        label="Tools"
        value={node.tools ?? []}
        placeholder="tool_a, tool_b"
        description="Leave empty to inherit the agent tool set."
        onChange={(value) => onChange({ ...node, ...(value.length === 0 ? {} : { tools: value }) })}
      />
      <SchemaInspectorField
        id="wf-node-agent-output-schema"
        label="Output schema"
        value={node.outputSchema}
        onChange={(value) => onChange({ ...node, outputSchema: value })}
      />
      <WorkspaceInspectorField
        value={node.workspace}
        onChange={(value) => onChange({ ...node, workspace: value })}
      />
      <NumberInspectorField
        id="wf-node-agent-stall-ms"
        label="Stall timeout (ms)"
        value={node.stallMs}
        min={1000}
        step={1000}
        onChange={(value) => onChange({ ...node, stallMs: value })}
      />
      <div className="grid grid-cols-2 gap-2">
        <NumberInspectorField
          id="wf-node-agent-budget-calls"
          label="Max agent calls"
          value={budget.maxAgentCalls}
          min={1}
          onChange={(value) =>
            onChange({ ...node, budget: updateBudget(node, { maxAgentCalls: value }) })
          }
        />
        <NumberInspectorField
          id="wf-node-agent-budget-steps"
          label="Max steps"
          value={budget.maxSteps}
          min={1}
          onChange={(value) =>
            onChange({ ...node, budget: updateBudget(node, { maxSteps: value }) })
          }
        />
        <NumberInspectorField
          id="wf-node-agent-budget-tokens"
          label="Max tokens"
          value={budget.maxTokens}
          min={1}
          onChange={(value) =>
            onChange({ ...node, budget: updateBudget(node, { maxTokens: value }) })
          }
        />
        <NumberInspectorField
          id="wf-node-agent-budget-cost"
          label="Max cost (USD)"
          value={budget.maxCostUsd}
          min={0}
          step={0.01}
          onChange={(value) =>
            onChange({ ...node, budget: updateBudget(node, { maxCostUsd: value }) })
          }
        />
      </div>
      <SelectInspectorField
        id="wf-node-budget-exhaustion"
        label="Budget exhaustion"
        value={budget.onExhaustion}
        items={[
          { value: 'error', label: 'Fail step' },
          { value: 'ask', label: 'Ask for approval' },
          { value: 'close', label: 'Close run' },
        ]}
        onChange={(value) =>
          onChange({
            ...node,
            budget: updateBudget(node, {
              onExhaustion: value as 'ask' | 'error' | 'close',
            }),
          })
        }
      />
      <ListTextInspectorField
        id="wf-node-agent-allow"
        label="Allow tools"
        value={node.permissions?.allow ?? []}
        placeholder="tool_a, tool_b"
        onChange={(value) =>
          onChange({
            ...node,
            permissions: {
              ...(node.permissions ?? {}),
              ...(value.length === 0 ? { allow: undefined } : { allow: value }),
            },
          })
        }
      />
      <ListTextInspectorField
        id="wf-node-agent-deny"
        label="Deny tools"
        value={node.permissions?.deny ?? []}
        placeholder="tool_a, tool_b"
        onChange={(value) =>
          onChange({
            ...node,
            permissions: {
              ...(node.permissions ?? {}),
              ...(value.length === 0 ? { deny: undefined } : { deny: value }),
            },
          })
        }
      />
    </div>
  );
}
