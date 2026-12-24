import type { MemoryTraceRow, MemoryTriageVerdict } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { CheckIcon, ChevronRightIcon, MinusIcon, TriangleAlertIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { memoryTracesQuery } from '@/shared/api';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/shared/ui/collapsible';
import { PolicySection } from './memory-policy-sections';

const VERDICT_ICONS: Record<MemoryTriageVerdict, ReactNode> = {
  promoted: <CheckIcon className="size-3.5 shrink-0 text-status-ok" aria-hidden="true" />,
  dropped: <MinusIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />,
  fallback: <TriangleAlertIcon className="size-3.5 shrink-0 text-status-warn" aria-hidden="true" />,
};

export function MemoryTriageSection({ orgId, agentId }: { orgId: string; agentId: string | null }) {
  const tracesQuery = useQuery(memoryTracesQuery(orgId, agentId ?? '', 100));
  const traces = tracesQuery.data ?? [];
  if (traces.length === 0) {
    return null;
  }
  return (
    <PolicySection title="Memory triage">
      <Collapsible>
        <CollapsibleTrigger className="group flex w-full items-center gap-1.5 rounded-md px-1 py-1.5 text-sm hover:bg-muted/50">
          <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground transition-transform group-data-[panel-open]:rotate-90" />
          Last triage
          <span className="text-[11px] text-muted-foreground tabular-nums">{traces.length}</span>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="flex flex-col gap-1 pt-1" data-testid="memory-triage-list">
            {traces.map((trace) => (
              <TraceRow key={trace.id} trace={trace} />
            ))}
          </div>
        </CollapsibleContent>
      </Collapsible>
    </PolicySection>
  );
}

function TraceRow({ trace }: { trace: MemoryTraceRow }) {
  const instructions = trace.instructions ?? null;
  if (instructions === null) {
    return (
      <div
        className="flex items-start gap-2 rounded-lg border px-3 py-2"
        data-testid="memory-triage-row"
      >
        <TraceRowSummary trace={trace} />
      </div>
    );
  }
  return (
    <Collapsible className="overflow-hidden rounded-lg border" data-testid="memory-triage-row">
      <div className="flex items-start gap-2 px-3 py-2">
        <TraceRowSummary trace={trace} />
        <CollapsibleTrigger
          className="group -my-1 -mr-1 shrink-0 self-center rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
          aria-label="Show the exact instructions sent to the decision model"
          data-testid="memory-triage-instructions-toggle"
        >
          <ChevronRightIcon className="size-3.5 shrink-0 transition-transform group-data-[panel-open]:rotate-90" />
        </CollapsibleTrigger>
      </div>
      <CollapsibleContent className="border-t px-3 py-2">
        <div
          className="whitespace-pre-wrap font-mono text-[11px] text-muted-foreground leading-snug"
          data-testid="memory-triage-instructions"
        >
          {instructions}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

function TraceRowSummary({ trace }: { trace: MemoryTraceRow }) {
  return (
    <>
      <span className="mt-0.5 shrink-0">{VERDICT_ICONS[trace.verdict]}</span>
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="text-sm leading-snug">{trace.text}</p>
        <p className="text-[11px] text-muted-foreground leading-snug">{verdictLine(trace)}</p>
      </div>
      <p className="ml-auto shrink-0 text-[11px] text-muted-foreground">
        {relativeTimeText(trace.createdAt)}
      </p>
    </>
  );
}

function verdictLine(trace: MemoryTraceRow): string {
  const parts: string[] = [trace.verdict];
  if (trace.probability === null) {
    parts.push('no probability');
  } else {
    parts.push(
      `probability ${formatProbability(trace.probability)} ${
        trace.probability >= trace.threshold ? '≥' : '<'
      } ${formatProbability(trace.threshold)}`,
    );
  }
  if (trace.model) {
    parts.push(trace.model);
  }
  if (trace.reason) {
    parts.push(trace.reason);
  }
  return parts.join(' · ');
}

function formatProbability(value: number): string {
  return value.toFixed(2);
}
