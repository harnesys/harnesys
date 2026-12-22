import type { Agent } from '@/entities/agent';
import { graphTypeIcon, specByType } from '@/features/manage-agent';
import { cn } from '@/shared/lib/utils';
import { StatusDot, type StatusDotTone } from '@/shared/ui/status-dot';
import type { GraphTraceStep } from '../model/graph-trace';

function formatDuration(ms: number): string {
  if (ms < 1000) {
    return `${Math.round(ms)}ms`;
  }
  return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`;
}

function formatTokens(value: number): string {
  if (value >= 1000) {
    return `${(value / 1000).toFixed(1)}k`;
  }
  return String(value);
}

function statusTone(step: GraphTraceStep): StatusDotTone {
  if (step.status === 'error') {
    return 'danger';
  }
  if (step.status === 'waiting') {
    return 'wait';
  }
  if (step.status === 'running') {
    return 'live';
  }
  return 'ok';
}

function stepUsage(step: GraphTraceStep): { prompt: number; generated: number; cost?: number } {
  let prompt = 0;
  let generated = 0;
  let cost: number | undefined;
  for (const usage of step.usage) {
    prompt += usage.promptTokens;
    generated += usage.generatedTokens;
    if (usage.costUsd !== undefined) {
      cost = (cost ?? 0) + usage.costUsd;
    }
  }
  return { prompt, generated, ...(cost !== undefined ? { cost } : {}) };
}

function routeLabelOf(agent: Agent, nodeId: string, route: string | null | undefined) {
  if (!route) {
    return undefined;
  }
  const node = agent.graph.nodes[nodeId] as
    | { type?: string; routes?: Array<{ key: string; label?: string }> }
    | undefined;
  if (node?.type !== 'control:route') {
    return route;
  }
  return node.routes?.find((item) => item.key === route)?.label ?? route;
}

function RouteLine({ agent, step }: { agent: Agent; step: GraphTraceStep }) {
  const routeLabel = routeLabelOf(agent, step.nodeId, step.route);
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-1 pl-[22px] text-[10px] leading-snug">
      {step.route ? (
        <span className="rounded-sm bg-live/12 px-1 font-medium text-foreground">
          route: {routeLabel ?? step.route}
        </span>
      ) : null}
      {step.fallback ? (
        <span className="rounded-sm bg-status-warn/15 px-1 font-medium text-status-warn">
          fallback
        </span>
      ) : null}
      {step.confidence !== undefined ? (
        <span className="font-mono text-muted-foreground tabular-nums">
          {Math.round(step.confidence * 100)}%
        </span>
      ) : null}
    </span>
  );
}

function UsageLine({ step }: { step: GraphTraceStep }) {
  const tokens = stepUsage(step);
  const models = [...new Set(step.usage.map((usage) => usage.model).filter(Boolean))];
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-1 pl-[22px] font-mono text-[10px] text-muted-foreground tabular-nums">
      {models.length > 0 ? <span className="truncate">{models.join(', ')}</span> : null}
      <span>
        {formatTokens(tokens.prompt)} in · {formatTokens(tokens.generated)} out
      </span>
      {tokens.cost !== undefined ? <span>· ${tokens.cost.toFixed(4)}</span> : null}
    </span>
  );
}

function EdgeLine({ agent, step }: { agent: Agent; step: GraphTraceStep }) {
  const edge = step.edge;
  if (!edge) {
    return null;
  }
  const edgeTargetLabel = specByType(agent.graph.nodes[edge.toNodeId]?.type ?? '')?.label;
  const suffix =
    edgeTargetLabel && edgeTargetLabel !== edge.toNodeId ? ` (${edgeTargetLabel})` : '';
  return (
    <div className="flex min-w-0 items-center gap-1 px-1.5 pt-0.5 pb-1 pl-[26px] font-mono text-[10px] text-muted-foreground">
      <span>→</span>
      <span className="truncate">
        {edge.toNodeId}
        {suffix}
      </span>
      {edge.when !== undefined ? (
        <span className="truncate text-muted-foreground/70" title={edge.when}>
          when {edge.when}
        </span>
      ) : null}
      {edge.jump === true ? <span className="text-muted-foreground/70">jump</span> : null}
    </div>
  );
}

export function TraceStepRow({
  agent,
  step,
  selected,
  onSelect,
}: {
  agent: Agent;
  step: GraphTraceStep;
  selected: boolean;
  onSelect: () => void;
}) {
  const spec = specByType(step.nodeType);
  const Icon = graphTypeIcon(step.nodeType);
  const hasRoute = step.route !== undefined || step.fallback === true;
  return (
    <li data-testid={`graph-trace-step-${step.step}`}>
      <button
        type="button"
        onClick={onSelect}
        className={cn(
          'flex w-full flex-col gap-1 rounded-md px-1.5 py-1.5 text-left transition-colors',
          selected ? 'bg-accent/60' : 'hover:bg-accent/40',
        )}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="w-4 shrink-0 text-right font-mono text-[9px] text-muted-foreground/70 tabular-nums">
            {step.step}
          </span>
          <Icon className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate font-medium text-[12px] leading-tight">{step.nodeId}</span>
          <span className="truncate text-[9px] text-muted-foreground uppercase">
            {spec?.label ?? step.nodeType}
          </span>
          <span className="ml-auto flex shrink-0 items-center gap-1 font-mono text-[10px] text-muted-foreground tabular-nums">
            <StatusDot tone={statusTone(step)} label={step.status} />
            {step.durationMs !== undefined ? formatDuration(step.durationMs) : step.status}
          </span>
        </span>
        {hasRoute ? <RouteLine agent={agent} step={step} /> : null}
        {step.usage.length > 0 ? <UsageLine step={step} /> : null}
        {step.error ? (
          <span className="pl-[22px] text-[10px] text-destructive leading-snug">{step.error}</span>
        ) : null}
      </button>
      <EdgeLine agent={agent} step={step} />
    </li>
  );
}
