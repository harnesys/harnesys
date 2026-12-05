import type { ProviderModelPublic } from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import type { AgentModelRef, Node } from 'harnesys';
import { isModelBearingNode, modelRefOfNode } from 'harnesys/domain';
import { useState } from 'react';
import { type Agent, formatContextWindow } from '@/entities/agent';
import {
  effortLabel,
  graphTypeIcon,
  ModelSelect,
  modelEfforts,
  modelIdOfRef,
  refOfModelId,
  sanitizeForModel,
  specByType,
  updateAgentGraph,
  withModelRef,
} from '@/features/manage-agent';
import { providersQuery } from '@/shared/api';
import { getActiveOrgId } from '@/shared/api/active-org';
import { formatPricePer1M } from '@/shared/lib/format-price';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { toast } from '@/shared/ui/toast';
import { Section } from './section';

interface ModelNodeEntry {
  id: string;
  node: Node;
}

export function ModelSection({ agent }: { agent: Agent }) {
  const entries: ModelNodeEntry[] = Object.entries(agent.graph.nodes)
    .filter(([, node]) => isModelBearingNode(node))
    .map(([id, node]) => ({ id, node }));
  if (entries.length === 0) {
    return (
      <Section label="Model">
        <div className="flex flex-col gap-0.5 px-1.5">
          <p className="truncate font-mono text-[11px] text-muted-foreground">No model assigned</p>
          <p className="text-[11px] text-muted-foreground leading-snug">
            Set a model on the graph default node to chat.
          </p>
        </div>
      </Section>
    );
  }
  return (
    <Section label="Model" hint={entries.length > 1 ? String(entries.length) : undefined}>
      <div className="flex flex-col gap-3">
        {entries.map((entry) => (
          <NodeModelRow key={entry.id} agent={agent} nodeId={entry.id} node={entry.node} />
        ))}
      </div>
    </Section>
  );
}

function NodeModelRow({ agent, nodeId, node }: { agent: Agent; nodeId: string; node: Node }) {
  const providers = useQuery(providersQuery(getActiveOrgId() ?? '')).data ?? [];
  const [pending, setPending] = useState(false);
  const ref = modelRefOfNode(node);
  const modelId = modelIdOfRef(ref, providers);
  const levels = modelEfforts(modelId, providers);
  const model = providers
    .flatMap((provider) => provider.models)
    .find((entry) => entry.id === modelId);
  const isPrimary = agent.graph.primary === nodeId;
  const spec = specByType(node.type);
  const Icon = graphTypeIcon(node.type);
  const persist = async (nextRef: AgentModelRef | undefined) => {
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
      <div className="flex min-w-0 items-center gap-1.5 px-1.5">
        <ModelSelect
          id={`node-${nodeId}-model`}
          orgId={agent.orgId}
          size="sm"
          value={modelId}
          disabled={pending}
          triggerClassName="min-w-0 flex-1"
          placeholder="Select model"
          kinds={node.type === 'control:route' ? ['decision', 'chat'] : ['chat']}
          onChange={onModelChange}
        />
        {ref && levels.length > 0 ? (
          <Select
            items={levels.map((item) => ({ value: item, label: effortLabel(item) }))}
            value={ref.effort ?? null}
            disabled={pending}
            onValueChange={(next) => {
              if (typeof next === 'string') {
                onEffortChange(next);
              }
            }}
          >
            <SelectTrigger
              id={`node-${nodeId}-effort`}
              size="sm"
              className="min-w-0 flex-1"
              data-testid={`node-${nodeId}-effort`}
            >
              {ref.effort ? (
                <span className="min-w-0 flex-1 truncate text-left">{effortLabel(ref.effort)}</span>
              ) : (
                <SelectValue placeholder="Effort" />
              )}
            </SelectTrigger>
            <SelectContent className="w-full" align="start">
              {levels.map((item) => (
                <SelectItem key={item} value={item}>
                  {effortLabel(item)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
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

function modelSummary(model: ProviderModelPublic): string {
  const parts: string[] = [];
  if (model.contextWindow) {
    parts.push(`${formatContextWindow(model.contextWindow)} ctx`);
  }
  const maxOut = model.top_provider?.max_completion_tokens;
  if (maxOut) {
    parts.push(`${formatContextWindow(maxOut)} out`);
  }
  if (model.pricing?.prompt !== undefined) {
    parts.push(`in ${formatPricePer1M(model.pricing.prompt)}`);
  }
  if (model.pricing?.completion !== undefined) {
    parts.push(`out ${formatPricePer1M(model.pricing.completion)}`);
  }
  return parts.join(' · ');
}
