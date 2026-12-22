import type { AgentNode, WorkflowBudget } from '@harnesys/contracts';
import type { Agent } from '@/entities/agent';
import {
  GraphAgentToolsContext,
  ToolSetControl,
  useGraphAgentTools,
} from '@/features/manage-agent';
import { getActiveOrgId } from '@/shared/api/active-org';
import {
  InspectorSection,
  ListTextInspectorField,
  NumberInspectorField,
  SelectInspectorField,
} from './workflow-inspector-fields';

function updateBudget(node: AgentNode, patch: Partial<WorkflowBudget>): WorkflowBudget {
  const current: WorkflowBudget = node.budget ?? { onExhaustion: 'error' };
  return { ...current, ...patch };
}

function withAgentTools(node: AgentNode, tools: string[] | undefined): AgentNode {
  if (tools === undefined) {
    const { tools: _current, ...rest } = node;
    return rest;
  }
  return { ...node, tools };
}

export function AgentToolsFields({
  node,
  agent,
  orgId,
  onChange,
}: {
  node: AgentNode;
  agent: Agent | undefined;
  orgId?: string;
  onChange: (node: AgentNode) => void;
}) {
  const activeOrgId = orgId ?? getActiveOrgId() ?? '';
  const graphTools = useGraphAgentTools(activeOrgId, node.agentId, agent?.tools);
  return (
    <div className="flex flex-col gap-4" data-testid="wf-node-agent-tools-section">
      <InspectorSection label="Tools" hint="All / Selected / None">
        <GraphAgentToolsContext value={graphTools}>
          <div data-testid="wf-node-agent-tools">
            <ToolSetControl
              tools={node.tools}
              onChange={(tools) => onChange(withAgentTools(node, tools))}
              testId="wf-node-agent-tools-mode"
              pickerTestId="wf-node-agent-tools-picker"
            />
          </div>
        </GraphAgentToolsContext>
        <p className="px-0.5 text-[10px] text-muted-foreground leading-snug">
          All agent tools sends every tool the agent can call. Selected narrows this step; None
          disables tools for it.
        </p>
      </InspectorSection>
      <InspectorSection label="Permission overrides">
        <ListTextInspectorField
          id="wf-node-agent-allow"
          label="Allow tools"
          value={node.permissions?.allow ?? []}
          placeholder="tool_a, tool_b"
          description="Node-level allow list applied on top of the agent permissions."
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
          description="Node-level deny list applied on top of the agent permissions."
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
      </InspectorSection>
    </div>
  );
}

export function AgentLimitsFields({
  node,
  onChange,
}: {
  node: AgentNode;
  onChange: (node: AgentNode) => void;
}) {
  const budget = node.budget ?? { onExhaustion: 'error' };
  return (
    <>
      <InspectorSection label="Step limits">
        <NumberInspectorField
          id="wf-node-agent-stall-ms"
          label="Stall timeout (ms)"
          value={node.stallMs}
          min={1000}
          step={1000}
          description="Fail the step when the agent stops making progress for this long."
          onChange={(value) => onChange({ ...node, stallMs: value })}
        />
      </InspectorSection>
      <InspectorSection label="Budget" hint="Per step attempt">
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
          description="What happens when a step budget limit is reached."
          onChange={(value) =>
            onChange({
              ...node,
              budget: updateBudget(node, {
                onExhaustion: value as 'ask' | 'error' | 'close',
              }),
            })
          }
        />
        <p className="px-0.5 text-[10px] text-muted-foreground leading-snug">
          Token budgets count prompt and completion tokens across every model call in the step.
        </p>
      </InspectorSection>
    </>
  );
}
