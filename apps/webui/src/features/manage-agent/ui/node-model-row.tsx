import { useQuery } from '@tanstack/react-query';
import type { AgentModelRef, Node } from 'harnesys';
import { modelRefOfNode, ORG_DECISION_MODEL_REF } from 'harnesys/domain';
import { useState } from 'react';
import type { Agent } from '@/entities/agent';
import { providersQuery } from '@/shared/api';
import { getActiveOrgId } from '@/shared/api/active-org';
import { toast } from '@/shared/ui/toast';
import { specByType } from '../model/agent-graph-catalog';
import { modelIdOfRef, refOfModelId, withModelRef } from '../model/agent-graph-model-ref';
import { modelEfforts, sanitizeForModel } from '../model/agent-model-info';
import { modelSummary } from '../model/model-summary';
import { updateAgentGraph } from '../model/update-agent';
import { graphTypeIcon } from './agent-graph-appearance';
import { EffortSlider } from './effort-slider';
import { ModelSelect } from './model-select';

export function NodeModelRow({
  agent,
  nodeId,
  node,
}: {
  agent: Agent;
  nodeId: string;
  node: Node;
}) {
  const providers = useQuery(providersQuery(getActiveOrgId() ?? '')).data ?? [];
  const [pending, setPending] = useState(false);
  const ref = modelRefOfNode(node);
  const orgDecision = node.type === 'control:route' && node.model === ORG_DECISION_MODEL_REF;
  const modelId = orgDecision ? ORG_DECISION_MODEL_REF : modelIdOfRef(ref, providers);
  const levels = modelEfforts(modelId, providers);
  const model = providers
    .flatMap((provider) => provider.models)
    .find((entry) => entry.id === modelId);
  const isPrimary = agent.graph.primary === nodeId;
  const spec = specByType(node.type);
  const Icon = graphTypeIcon(node.type);
  const persist = async (nextRef: AgentModelRef | string | undefined) => {
    setPending(true);
    const graph = {
      ...agent.graph,
      nodes: { ...agent.graph.nodes, [nodeId]: withModelRef(node, nextRef) },
    };
    try {
      await updateAgentGraph(agent.orgId, agent.id, graph);
    } catch (error) {
      toast.add({ title: error instanceof Error ? error.message : 'Could not save node model' });
    } finally {
      setPending(false);
    }
  };
  const onModelChange = (nextId: string | null) => {
    if (!nextId) {
      return;
    }
    if (nextId === ORG_DECISION_MODEL_REF) {
      void persist(ORG_DECISION_MODEL_REF);
      return;
    }
    const mapped = refOfModelId(nextId, providers);
    if (!mapped) {
      return;
    }
    const sanitized = sanitizeForModel(nextId, ref?.effort, ref?.generation, providers);
    void persist({
      ...mapped,
      ...(sanitized.effort ? { effort: sanitized.effort } : {}),
      ...(sanitized.generation ? { generation: sanitized.generation } : {}),
    });
  };
  const onEffortChange = (next: string | null) => {
    if (!ref) {
      return;
    }
    const { effort: _dropped, ...rest } = ref;
    void persist(next ? { ...rest, effort: next } : rest);
  };
  return (
    <div className="flex flex-col gap-1.5" data-testid={`node-model-${nodeId}`}>
      <div className="flex min-w-0 items-center gap-1.5 px-1.5">
        <Icon className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="truncate font-medium font-mono text-[12px] leading-tight">{nodeId}</span>
        {spec ? (
          <span className="shrink-0 font-mono text-[9px] text-muted-foreground/70 uppercase tracking-wide">
            {spec.label}
          </span>
        ) : null}
        {isPrimary ? (
          <span className="ml-auto shrink-0 rounded bg-primary/15 px-1 font-medium text-[9px] text-primary uppercase leading-4 tracking-wide">
            Default
          </span>
        ) : null}
      </div>
      <div className="flex min-w-0 flex-col gap-1.5 px-1.5">
        <ModelSelect
          id={`node-${nodeId}-model`}
          orgId={agent.orgId}
          size="sm"
          value={modelId}
          disabled={pending}
          triggerClassName="w-full min-w-0"
          placeholder="Select model"
          kinds={node.type === 'control:route' ? ['decision', 'chat'] : ['chat']}
          topOptions={
            node.type === 'control:route'
              ? [{ value: ORG_DECISION_MODEL_REF, label: 'Org decision model (System One)' }]
              : undefined
          }
          onChange={onModelChange}
        />
        {ref && levels.length > 0 ? (
          <EffortSlider
            id={`node-${nodeId}-effort`}
            levels={levels}
            value={ref.effort ?? null}
            fallback={model?.defaultEffort}
            disabled={pending}
            onChange={onEffortChange}
          />
        ) : null}
      </div>
      {model ? (
        <p className="truncate px-1.5 font-mono text-[10px] text-muted-foreground/70 leading-snug">
          {modelSummary(model)}
        </p>
      ) : null}
    </div>
  );
}
