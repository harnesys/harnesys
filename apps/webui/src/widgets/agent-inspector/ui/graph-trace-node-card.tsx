import { graphTypeIcon, graphTypeTint, specByType } from '@/features/manage-agent';
import { cn } from '@/shared/lib/utils';
import { StatusDot, type StatusDotTone } from '@/shared/ui/status-dot';
import type { GraphTraceStep } from '../model/graph-trace';
import {
  TRACE_NODE_HEIGHT,
  TRACE_NODE_WIDTH,
  type TraceNodePosition,
} from '../model/graph-trace-layout';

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

export function TraceGraphNodeCard({
  id,
  nodeType,
  position,
  step,
  active,
  onSelect,
}: {
  id: string;
  nodeType: string;
  position: TraceNodePosition;
  step: GraphTraceStep | undefined;
  active: boolean;
  onSelect: () => void;
}) {
  const spec = specByType(nodeType);
  const Icon = graphTypeIcon(nodeType);
  const tint = graphTypeTint(nodeType);
  const visited = step !== undefined;
  return (
    <button
      type="button"
      title={`${id} · ${spec?.label ?? nodeType}`}
      data-testid={`graph-trace-node-${id}`}
      onClick={onSelect}
      className={cn(
        'absolute flex items-center gap-1.5 rounded-md border bg-popover px-1.5 text-left shadow-sm transition-shadow',
        visited ? 'border-sidebar-ring/50' : 'border-border',
        active &&
          'border-sidebar-ring shadow-[0_0_0_4px_color-mix(in_oklab,var(--sidebar-ring)_20%,transparent)] ring-2 ring-sidebar-ring',
      )}
      style={{
        left: position.x,
        top: position.y,
        width: TRACE_NODE_WIDTH,
        height: TRACE_NODE_HEIGHT,
      }}
    >
      <span
        className={cn(
          'flex size-6 shrink-0 items-center justify-center rounded-[6px]',
          tint.iconWrap,
        )}
      >
        <Icon className="size-3.5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium text-[13px] leading-4">{id}</span>
        <span className={cn('block truncate font-mono text-[9px] leading-3', tint.label)}>
          {spec?.label ?? nodeType}
        </span>
      </span>
      {step && (active || step.status === 'error') ? (
        <StatusDot tone={statusTone(step)} label={step.status} />
      ) : null}
      {visited && step ? (
        <span className="absolute -top-1.5 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-sidebar-ring px-1 font-medium font-mono text-[9px] text-background leading-none">
          {step.step}
        </span>
      ) : null}
    </button>
  );
}
