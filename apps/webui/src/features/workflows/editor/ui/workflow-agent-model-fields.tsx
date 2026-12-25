import type { AgentNode } from '@harnesys/contracts';
import type { ProviderModelPublic, ProviderPublic } from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useMemo } from 'react';
import { type Agent, toClientAgentFromPublic } from '@/entities/agent';
import {
  EffortSlider,
  ModelSelect,
  modelEfforts,
  modelIdOfRef,
  modelSummary,
  refOfModelId,
  sanitizeForModel,
} from '@/features/manage-agent';
import { getActiveOrgId } from '@/shared/api/active-org';
import { orgScopedAgentsQuery } from '@/shared/api/agents';
import { providersQuery } from '@/shared/api/providers';
import { InspectorField } from './workflow-inspector-fields';

export function useWorkflowNodeAgent(
  orgId: string | undefined,
  agentId: string | null,
): Agent | undefined {
  const activeOrgId = orgId ?? getActiveOrgId() ?? '';
  const query = useQuery({
    ...orgScopedAgentsQuery(activeOrgId),
    enabled: Boolean(activeOrgId && agentId !== null),
  });
  const record =
    agentId === null ? undefined : query.data?.items.find((item) => item.id === agentId);
  return useMemo(
    () => (record === undefined ? undefined : toClientAgentFromPublic(record)),
    [record],
  );
}

export function matchingWorkflowModelId(
  value: string | undefined,
  providers: ProviderPublic[],
): string | null {
  if (!value) {
    return null;
  }
  const slash = value.indexOf('/');
  if (slash > 0 && slash < value.length - 1) {
    const mapped = modelIdOfRef(
      { provider: value.slice(0, slash), model: value.slice(slash + 1) },
      providers,
    );
    if (mapped !== null) {
      return mapped;
    }
  }
  for (const provider of providers) {
    const found = provider.models.find((model) => model.name === value || model.id === value);
    if (found) {
      return found.id;
    }
  }
  return null;
}

export function findProviderModel(
  modelId: string | null | undefined,
  providers: ProviderPublic[],
): ProviderModelPublic | undefined {
  if (!modelId) {
    return undefined;
  }
  for (const provider of providers) {
    const found = provider.models.find((model) => model.id === modelId);
    if (found) {
      return found;
    }
  }
  return undefined;
}

function modelInfoOf(
  nodeModel: string | undefined,
  agent: Agent | undefined,
  effectiveModel: ProviderModelPublic | undefined,
): string | undefined {
  if (effectiveModel !== undefined) {
    return modelSummary(effectiveModel) || undefined;
  }
  if (nodeModel === undefined && agent?.primaryModel) {
    return `${agent.primaryModel.provider}/${agent.primaryModel.model}`;
  }
  return undefined;
}

function sourceLabelOf(
  nodeModel: string | undefined,
  matchedModelId: string | null,
  agent: Agent | undefined,
): string {
  if (nodeModel === undefined) {
    return agent ? `Inherits ${agent.name}` : 'Inherits the agent model';
  }
  return matchedModelId === null ? 'Not in the model catalog' : 'Pinned for this step';
}

export function AgentModelFields({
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
  const providers =
    useQuery({
      ...providersQuery(activeOrgId),
      enabled: Boolean(activeOrgId),
    }).data ?? [];
  const matchedModelId = matchingWorkflowModelId(node.model, providers);
  let effectiveModelId: string | null = null;
  if (node.model === undefined) {
    if (agent?.primaryModel) {
      effectiveModelId = modelIdOfRef(agent.primaryModel, providers);
    }
  } else {
    effectiveModelId = matchedModelId;
  }
  const effectiveModel = findProviderModel(effectiveModelId, providers);
  const levels = modelEfforts(effectiveModelId, providers);
  const inheritedEffort = agent?.primaryModel?.effort;
  let fallbackEffort: string | undefined = effectiveModel?.defaultEffort;
  if (inheritedEffort && levels.some((level) => level === inheritedEffort)) {
    fallbackEffort = inheritedEffort;
  }
  const selectValue = node.model === undefined ? null : (matchedModelId ?? node.model);
  const unmatchedLabel =
    node.model !== undefined && matchedModelId === null
      ? `${node.model} — not attached`
      : undefined;
  const updateModel = (next: string | null) => {
    if (next === null) {
      const { model: _model, ...rest } = node;
      onChange(rest);
      return;
    }
    const mapped = refOfModelId(next, providers);
    if (!mapped) {
      return;
    }
    const sanitized = sanitizeForModel(next, node.effort, null, providers);
    const updated: AgentNode = { ...node, model: `${mapped.provider}/${mapped.model}` };
    if (node.effort !== undefined && sanitized.effort === null) {
      delete updated.effort;
    }
    onChange(updated);
  };
  const updateEffort = (next: string | null) => {
    if (next === null) {
      const { effort: _effort, ...rest } = node;
      onChange(rest);
      return;
    }
    onChange({ ...node, effort: next });
  };
  const summaryText = [
    sourceLabelOf(node.model, matchedModelId, agent),
    modelInfoOf(node.model, agent, effectiveModel),
  ]
    .filter((part) => part)
    .join(' · ');
  let effortControl: ReactNode = null;
  if (levels.length > 0) {
    effortControl = (
      <EffortSlider
        id="wf-node-agent-effort"
        levels={levels}
        value={node.effort ?? null}
        fallback={fallbackEffort}
        onChange={updateEffort}
      />
    );
  } else if (node.effort !== undefined) {
    effortControl = (
      <div className="flex items-center justify-between gap-2 px-0.5 text-[11px]">
        <span className="text-muted-foreground">Effort</span>
        <span className="flex items-center gap-2">
          <span className="font-mono text-foreground/80">{node.effort}</span>
          <button
            type="button"
            className="text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            onClick={() => updateEffort(null)}
          >
            Use default
          </button>
        </span>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3" data-testid="wf-node-agent-model-section">
      <InspectorField
        label="Model override"
        htmlFor="wf-node-agent-model"
        description="Blank inherits the agent model and effort."
      >
        <div data-testid="wf-node-agent-model">
          <ModelSelect
            id="wf-node-agent-model"
            orgId={activeOrgId}
            value={selectValue}
            emptyLabel="Inherit from agent"
            unmatchedLabel={unmatchedLabel}
            placeholder="Select model"
            triggerClassName="h-8 w-full min-w-0"
            onChange={updateModel}
          />
        </div>
      </InspectorField>
      {summaryText.length > 0 ? (
        <p
          className="truncate px-0.5 font-mono text-[10px] text-muted-foreground/70 leading-snug"
          title={summaryText}
          data-testid="wf-node-agent-model-info"
        >
          {summaryText}
        </p>
      ) : null}
      {effortControl}
      <p className="px-0.5 text-[10px] text-muted-foreground leading-snug">
        A model override applies only to this step. Effort uses the selected model&apos;s supported
        levels.
      </p>
    </div>
  );
}
