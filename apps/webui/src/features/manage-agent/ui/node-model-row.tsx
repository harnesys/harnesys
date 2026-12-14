import type { ProviderModelPublic } from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import type { AgentModelRef, Node } from 'harnesys';
import { modelRefOfNode } from 'harnesys/domain';
import { useState } from 'react';
import { type Agent, formatContextWindow } from '@/entities/agent';
import { providersQuery } from '@/shared/api';
import { getActiveOrgId } from '@/shared/api/active-org';
import { formatPricePer1M } from '@/shared/lib/format-price';
import { Slider } from '@/shared/ui/slider';
import { toast } from '@/shared/ui/toast';
import { specByType } from '../model/agent-graph-catalog';
import { modelIdOfRef, refOfModelId, withModelRef } from '../model/agent-graph-model-ref';
import { modelEfforts, sanitizeForModel } from '../model/agent-model-info';
import { updateAgentGraph } from '../model/update-agent';
import { graphTypeIcon } from './agent-graph-appearance';
import { effortLabel } from './effort-label';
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

function EffortSlider({
  id,
  levels,
  value,
  fallback,
  disabled,
  onChange,
}: {
  id: string;
  levels: string[];
  value: string | null;
  fallback?: string;
  disabled: boolean;
  onChange: (next: string | null) => void;
}) {
  const initial = value ?? (fallback && levels.includes(fallback) ? fallback : undefined);
  const initialIndex = initial ? levels.indexOf(initial) : 0;
  const [draft, setDraft] = useState<number | null>(null);
  const index = draft ?? Math.max(0, initialIndex);
  const current = levels[index] ?? initial;
  const max = Math.max(0, levels.length - 1);
  return (
    <div className="flex flex-col gap-1.5" data-slot="effort-slider" data-testid={id}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[11px] text-muted-foreground">Effort</span>
        <span className="font-medium text-[12px]">
          {current ? effortLabel(current) : 'Default'}
        </span>
      </div>
      <Slider
        min={0}
        max={max}
        step={1}
        value={index}
        disabled={disabled}
        onValueChange={(next) => {
          const resolved = Array.isArray(next) ? next[0] : next;
          if (typeof resolved === 'number' && Number.isFinite(resolved)) {
            setDraft(resolved);
          }
        }}
        onValueCommitted={() => {
          if (draft === null) {
            return;
          }
          const next = levels[draft];
          setDraft(null);
          if (next && next !== value) {
            onChange(next);
          }
        }}
      />
      <div className="mt-1.5 flex justify-between font-mono text-[9px] text-muted-foreground/70">
        <span>{effortLabel(levels[0] ?? '')}</span>
        <span>{effortLabel(levels[max] ?? '')}</span>
      </div>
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
