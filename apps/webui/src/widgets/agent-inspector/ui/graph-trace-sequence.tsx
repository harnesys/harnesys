import { ChevronRightIcon } from 'lucide-react';
import { Fragment } from 'react';
import { cn } from '@/shared/lib/utils';
import type { GraphTraceRun } from '../model/graph-trace';

export function TraceSequence({
  run,
  activeStep,
  onSelect,
}: {
  run: GraphTraceRun;
  activeStep: number | null;
  onSelect: (step: number) => void;
}) {
  return (
    <div
      className="flex items-center gap-0.5 overflow-x-auto p-1"
      data-testid="graph-trace-sequence"
    >
      {run.steps.map((step, index) => (
        <Fragment key={step.step}>
          {index > 0 ? (
            <ChevronRightIcon className="size-3 shrink-0 text-muted-foreground/40" />
          ) : null}
          <button
            type="button"
            title={`Step ${step.step}: ${step.nodeId}${step.edge ? ` → ${step.edge.toNodeId}` : ''}`}
            onClick={() => onSelect(step.step)}
            className={cn(
              'flex shrink-0 items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 font-mono text-[10px] transition-colors',
              activeStep === step.step
                ? 'bg-sidebar-ring/15 text-foreground ring-1 ring-sidebar-ring'
                : 'text-muted-foreground hover:bg-accent/40 hover:text-foreground',
            )}
          >
            <span className="tabular-nums opacity-60">{step.step}</span>
            <span>{step.nodeId}</span>
            {step.route ? (
              <span className="rounded-sm bg-live/12 px-0.5 text-[9px] text-foreground">
                {step.route}
              </span>
            ) : null}
          </button>
        </Fragment>
      ))}
    </div>
  );
}
