import { cn } from '@/shared/lib/utils';
import { formatTimelineLlmCall, toolCallStatusClass } from '../model/agent-execution-format';
import { formatRunDuration } from '../model/run-format';
import type { RunTimelineEntry } from '../model/run-timeline';
import { useWorkflowAgentStepExecution } from '../model/use-agent-execution';

export interface TimelineAgentCallsProps {
  orgId: string;
  runId: string;
  entry: RunTimelineEntry;
}

export function TimelineAgentCalls({ orgId, runId, entry }: TimelineAgentCallsProps) {
  const active =
    entry.status === 'running' || entry.status === 'waiting' || entry.status === 'waiting_capacity';
  const attempt = Math.max(entry.attempt, 1) || 1;
  const query = useWorkflowAgentStepExecution({
    orgId,
    runId,
    pathKey: entry.pathKey,
    attempt,
    active,
  });
  const data = query.data;
  if (data === undefined || (data.llmCalls.length === 0 && data.toolCalls.length === 0)) {
    return null;
  }
  return (
    <div
      className="flex min-w-0 flex-col gap-0.5 border-border/40 border-t bg-muted/15 py-1 pr-3 font-mono text-[10px] leading-4"
      style={{ paddingLeft: 36 + Math.min(entry.depth, 4) * 8 }}
      data-testid={`run-timeline-agent-${entry.stepId}`}
    >
      {data.llmCalls.map((call) => {
        const line = formatTimelineLlmCall(call);
        return (
          <div
            key={`llm:${call.index}:${call.startedAt ?? ''}`}
            className="truncate text-muted-foreground"
            title={line}
          >
            {line}
          </div>
        );
      })}
      {data.toolCalls.map((call) => {
        const error = call.error?.trim() ?? '';
        return (
          <div
            key={`tool:${call.toolCallId}`}
            className="flex min-w-0 items-center gap-1"
            title={call.name}
          >
            <span className="shrink-0 text-muted-foreground">tool</span>
            <span className="truncate font-medium text-foreground">{call.name}</span>
            <span aria-hidden="true" className="shrink-0 text-muted-foreground">
              ·
            </span>
            <span className={cn('shrink-0', toolCallStatusClass(call.status))}>{call.status}</span>
            {call.durationMs === null ? null : (
              <>
                <span aria-hidden="true" className="shrink-0 text-muted-foreground">
                  ·
                </span>
                <span className="shrink-0 text-muted-foreground">
                  {formatRunDuration(call.durationMs)}
                </span>
              </>
            )}
            {error.length === 0 ? null : (
              <span className="truncate text-destructive" title={call.error ?? error}>
                · {call.error}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
