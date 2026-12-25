import type { MemoryTraceRow, MemoryTriageVerdict } from '@harnesys/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckIcon, ChevronRightIcon, MinusIcon, TriangleAlertIcon } from 'lucide-react';
import { type ReactNode, useEffect, useRef } from 'react';
import type { Agent } from '@/entities/agent';
import { memoryTracesQuery, memoryTracesQueryKey } from '@/shared/api';
import { useStudioLocation } from '@/shared/config/location';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/shared/ui/collapsible';

const VERDICT_ICONS: Record<MemoryTriageVerdict, ReactNode> = {
  promoted: <CheckIcon className="size-3.5 shrink-0 text-status-ok" aria-hidden="true" />,
  dropped: <MinusIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />,
  fallback: <TriangleAlertIcon className="size-3.5 shrink-0 text-status-warn" aria-hidden="true" />,
};

export function TriagePanel({ agent, streaming }: { agent: Agent; streaming: boolean }) {
  const { orgId } = useStudioLocation();
  const scopeId = orgId ?? agent.orgId;
  const queryClient = useQueryClient();
  const tracesQuery = useQuery(memoryTracesQuery(scopeId, agent.id, 100));
  const traces = tracesQuery.data ?? [];
  const wasStreaming = useRef(streaming);
  useEffect(() => {
    if (wasStreaming.current && !streaming) {
      void queryClient.invalidateQueries({
        queryKey: memoryTracesQueryKey(scopeId, agent.id, 100),
      });
    }
    wasStreaming.current = streaming;
  }, [streaming, scopeId, agent.id, queryClient]);
  if (traces.length === 0) {
    return null;
  }
  return (
    <section className="mt-7 flex flex-col gap-2" data-testid="memory-triage-section">
      <Collapsible className="group/triage">
        <div className="flex h-6 items-center px-1.5">
          <CollapsibleTrigger
            className="group/trigger flex min-w-0 items-center gap-1.5 rounded-md text-left transition-colors hover:text-foreground focus-visible:outline-none"
            data-testid="memory-triage-trigger"
          >
            <ChevronRightIcon
              className="size-3.5 shrink-0 text-muted-foreground transition-transform group-data-[open]/triage:rotate-90"
              aria-hidden="true"
            />
            <h2 className="truncate font-medium text-[11px] text-muted-foreground">Triage</h2>
            <span className="shrink-0 font-mono text-[10px] text-muted-foreground/70 tabular-nums">
              {traces.length}
            </span>
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent>
          <ol className="flex flex-col gap-0.5 pt-2" data-testid="memory-triage-list">
            {traces.map((trace) => (
              <li key={trace.id}>
                <TraceRow trace={trace} />
              </li>
            ))}
          </ol>
        </CollapsibleContent>
      </Collapsible>
    </section>
  );
}

function TraceRow({ trace }: { trace: MemoryTraceRow }) {
  const instructions = trace.instructions ?? null;
  if (instructions === null) {
    return (
      <div
        className="flex items-start gap-2 rounded-md px-1.5 py-1.5 transition-colors hover:bg-muted/50"
        data-testid="memory-triage-row"
      >
        <TraceRowSummary trace={trace} />
      </div>
    );
  }
  return (
    <Collapsible className="group/trace" data-testid="memory-triage-row">
      <div className="flex items-start gap-2 rounded-md px-1.5 py-1.5 transition-colors hover:bg-muted/50">
        <TraceRowSummary trace={trace} />
        <CollapsibleTrigger
          className="group/toggle -my-0.5 -mr-0.5 shrink-0 rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
          aria-label="Show the exact instructions sent to the decision model"
          data-testid="memory-triage-instructions-toggle"
        >
          <ChevronRightIcon
            className="size-3 shrink-0 transition-transform group-data-[open]/trace:rotate-90"
            aria-hidden="true"
          />
        </CollapsibleTrigger>
      </div>
      <CollapsibleContent>
        <div
          className="mr-1 mb-1.5 ml-5 whitespace-pre-wrap rounded-md border bg-muted/30 px-2 py-1.5 font-mono text-[10px] text-muted-foreground leading-snug"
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
      <span className="mt-px shrink-0">{VERDICT_ICONS[trace.verdict]}</span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="whitespace-pre-wrap break-words text-[11px] text-foreground/85 leading-snug">
          {trace.text}
        </p>
        <p className="flex items-baseline gap-1.5 font-mono text-[10px] text-muted-foreground/60 leading-snug">
          <span>{trace.verdict}</span>
          <span aria-hidden>·</span>
          <span>{probabilityLine(trace)}</span>
          <span className="ml-auto shrink-0">{relativeTimeText(trace.createdAt)}</span>
        </p>
        {trace.model ? (
          <p
            className="truncate font-mono text-[10px] text-muted-foreground/60 leading-snug"
            title={trace.model}
          >
            {trace.model}
          </p>
        ) : null}
        {trace.reason ? (
          <p className="whitespace-pre-wrap break-words text-[10px] text-muted-foreground/75 leading-snug">
            {trace.reason}
          </p>
        ) : null}
      </div>
    </>
  );
}

function probabilityLine(trace: MemoryTraceRow): string {
  if (trace.probability === null) {
    return 'no probability';
  }
  return `probability ${formatProbability(trace.probability)} ${
    trace.probability >= trace.threshold ? '≥' : '<'
  } ${formatProbability(trace.threshold)}`;
}

function formatProbability(value: number): string {
  return value.toFixed(2);
}
