import type { EvalEventFrame, EvalTrialTimeline } from '@harnesys/contracts';
import { useInfiniteQuery } from '@tanstack/react-query';
import { evalBenchTraceRootQueryKey, getEvalTrialTrace } from '@/shared/api/eval-lab-report';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Spinner } from '@/shared/ui/spinner';
import { formatWallTime } from '../../model/eval-format';
import { EVAL_PHASES, phaseLabel, phaseStatOf } from '../model/eval-phase-model';

const TRACE_PAGE_LIMIT = 100;
const MAX_TRACE_PAGES = 20;

function previewValue(value: unknown, maxChars = 400): string {
  if (value === undefined) {
    return '';
  }
  if (typeof value === 'string') {
    return value.length > maxChars ? `${value.slice(0, maxChars)}…` : value;
  }
  try {
    const text = JSON.stringify(value);
    if (text === undefined) {
      return '';
    }
    return text.length > maxChars ? `${text.slice(0, maxChars)}…` : text;
  } catch {
    return '[unserializable]';
  }
}

function eventTitle(frame: EvalEventFrame): string {
  const event = frame.event;
  if (event.type === 'run.started') {
    return 'Run started';
  }
  if (event.type === 'text.delta') {
    return `Text: ${previewValue(event.text)}`;
  }
  if (event.type === 'reasoning.delta') {
    return `Reasoning: ${previewValue(event.text)}`;
  }
  if (event.type === 'tool.started') {
    return `Tool started: ${event.name}`;
  }
  if (event.type === 'tool.completed') {
    return `Tool ${event.ok ? 'completed' : 'failed'}: ${event.name}`;
  }
  if (event.type === 'usage') {
    return `Usage: in ${event.inputTokens ?? '—'} / out ${event.outputTokens ?? '—'} / cost ${event.costUsd ?? '—'} (${event.costBasis})`;
  }
  if (event.type === 'run.notice') {
    return `Notice ${event.code}: ${event.message}`;
  }
  if (event.type === 'context') {
    return `Context ${event.kind}${event.supersedes ? ' (supersedes)' : ''}: ${previewValue(event.text)}`;
  }
  if (event.type === 'run.completed') {
    return `Run completed: ${previewValue(event.finalText)}`;
  }
  if (event.type === 'run.failed') {
    return `Run failed ${event.code}: ${event.message}`;
  }
  if (event.type === 'memory.snapshot') {
    return `Memory snapshot: ${event.facts.length} fact(s)${event.afterTurn === undefined ? '' : ` after turn ${event.afterTurn}`}`;
  }
  if (event.type === 'run.cancelled') {
    return `Run cancelled: ${event.reason}`;
  }
  return `Run timed out: ${event.reason}`;
}

function eventDetail(frame: EvalEventFrame): string {
  const event = frame.event;
  if (event.type === 'tool.started') {
    return previewValue(event.input, 800);
  }
  if (event.type === 'tool.completed') {
    if (!event.ok && event.error) {
      return event.error;
    }
    return previewValue(event.output, 800);
  }
  if (event.type === 'run.completed') {
    return previewValue(event.finalText, 1200);
  }
  if (event.type === 'context') {
    return previewValue(event.text, 800);
  }
  if (event.type === 'memory.snapshot') {
    return previewValue(event.facts, 800);
  }
  return '';
}

function eventTone(frame: EvalEventFrame): string {
  const event = frame.event;
  if (event.type === 'tool.completed') {
    return event.ok
      ? 'border-status-ok/30 text-status-ok'
      : 'border-destructive/30 text-destructive';
  }
  if (event.type === 'tool.started') {
    return 'border-live/30 text-live';
  }
  if (event.type === 'run.completed') {
    return 'border-status-ok/30 text-status-ok';
  }
  if (
    event.type === 'run.failed' ||
    event.type === 'run.timedOut' ||
    event.type === 'run.cancelled'
  ) {
    return 'border-destructive/30 text-destructive';
  }
  if (event.type === 'run.notice') {
    return 'border-status-warn/30 text-status-warn';
  }
  return 'text-muted-foreground';
}

function PhaseChips({ timeline }: { timeline: EvalTrialTimeline | null }) {
  if (!timeline) {
    return null;
  }
  const used = EVAL_PHASES.filter((phase) => (phaseStatOf(timeline, phase)?.events ?? 0) > 0);
  if (used.length === 0) {
    return null;
  }
  return (
    <div className="flex flex-wrap gap-1.5" data-testid="eval-trace-phases">
      {used.map((phase) => {
        const stats = phaseStatOf(timeline, phase);
        if (!stats) {
          return null;
        }
        return (
          <Badge key={phase} variant="outline" className="gap-1 font-normal">
            <span className="font-medium">{phaseLabel(phase)}</span>
            <span className="text-muted-foreground">
              {stats.steps} steps · {stats.toolCalls} tools · {stats.toolErrors} errors
              {stats.wallTimeMs > 0 ? ` · ~${formatWallTime(stats.wallTimeMs)}` : ''}
            </span>
          </Badge>
        );
      })}
    </div>
  );
}

function TraceEventRow({ frame }: { frame: EvalEventFrame }) {
  const detail = eventDetail(frame);
  return (
    <li className="flex flex-col gap-1 border-border/40 border-b px-2.5 py-1.5 text-xs last:border-b-0">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-[10px] text-muted-foreground">#{frame.seq}</span>
        <Badge variant="outline" className={`text-[10px] ${eventTone(frame)}`}>
          {frame.event.type}
        </Badge>
        <span className="min-w-0 flex-1 break-words">{eventTitle(frame)}</span>
        <span className="shrink-0 text-[10px] text-muted-foreground" title={frame.at}>
          {relativeTimeText(frame.at)}
        </span>
      </div>
      {detail.length > 0 ? (
        <pre className="max-h-32 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted/30 px-2 py-1 font-mono text-[11px] text-muted-foreground">
          {detail}
        </pre>
      ) : null}
    </li>
  );
}

export function EvalTraceTimeline({
  orgId,
  benchId,
  trialId,
}: {
  orgId: string;
  benchId: string;
  trialId: string;
}) {
  const traceQuery = useInfiniteQuery({
    queryKey: [
      ...evalBenchTraceRootQueryKey(orgId, benchId),
      trialId,
      'timeline',
      TRACE_PAGE_LIMIT,
    ],
    queryFn: ({ pageParam }) =>
      getEvalTrialTrace(orgId, benchId, trialId, {
        fromSeq: pageParam,
        limit: TRACE_PAGE_LIMIT,
      }),
    initialPageParam: 0,
    getNextPageParam: (lastPage, allPages) => {
      if (!lastPage.pagination.hasMore || allPages.length >= MAX_TRACE_PAGES) {
        return undefined;
      }
      return lastPage.pagination.nextFromSeq ?? undefined;
    },
  });

  if (traceQuery.isPending) {
    return (
      <div className="flex items-center justify-center py-4 text-muted-foreground">
        <Spinner className="size-4" />
      </div>
    );
  }
  if (traceQuery.isError) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-destructive text-xs" role="alert">
          Could not load trace: {traceQuery.error.message}
        </p>
        <Button variant="outline" size="xs" onClick={() => void traceQuery.refetch()}>
          Retry
        </Button>
      </div>
    );
  }

  const bySeq = new Map<number, EvalEventFrame>();
  for (const page of traceQuery.data.pages) {
    for (const frame of page.events) {
      bySeq.set(frame.seq, frame);
    }
  }
  const events = [...bySeq.values()].sort((left, right) => left.seq - right.seq);
  const timeline = traceQuery.data.pages[0]?.diagnosis.timeline ?? null;

  return (
    <div className="flex flex-col gap-2" data-testid={`eval-trace-timeline-${trialId}`}>
      <PhaseChips timeline={timeline} />
      {events.length === 0 ? (
        <p className="text-muted-foreground text-xs">No trace events recorded for this trial.</p>
      ) : (
        <ul className="max-h-80 overflow-auto rounded-lg border bg-card/40">
          {events.map((frame) => (
            <TraceEventRow key={frame.seq} frame={frame} />
          ))}
        </ul>
      )}
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-muted-foreground">
          {events.length} event{events.length === 1 ? '' : 's'} loaded
          {timeline ? ` of ${timeline.totalEvents} total` : ''}
        </span>
        {traceQuery.hasNextPage ? (
          <Button
            variant="outline"
            size="xs"
            disabled={traceQuery.isFetchingNextPage}
            onClick={() => void traceQuery.fetchNextPage()}
          >
            {traceQuery.isFetchingNextPage ? 'Loading…' : 'Read more'}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
