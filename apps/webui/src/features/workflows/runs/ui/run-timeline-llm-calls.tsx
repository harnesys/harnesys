import type { WorkflowLlmCall, WorkflowLlmToolCall } from '@harnesys/contracts';
import { WrenchIcon } from 'lucide-react';
import { cn } from '@/shared/lib/utils';
import { toolCallStatusClass } from '../model/agent-execution-format';
import { formatCompactCount, formatRunDuration } from '../model/run-format';
import type { RunTimelineEntry } from '../model/run-timeline';
import { useWorkflowLlmStepExecution } from '../model/use-workflow-llm-execution';

export interface TimelineLlmCallsProps {
  orgId: string;
  runId: string;
  entry: RunTimelineEntry;
}

function toolTitle(call: WorkflowLlmToolCall): string {
  const parts = [call.name, call.status];
  if (call.durationMs !== null) {
    parts.push(formatRunDuration(call.durationMs));
  }
  if (call.error) {
    parts.push(call.error);
  }
  return parts.join(' · ');
}

function callTitle(call: WorkflowLlmCall): string {
  const parts = [
    `#${call.index + 1}`,
    call.model ?? 'default',
    `${formatCompactCount(call.promptTokens)}→${formatCompactCount(call.outputTokens)} tok`,
  ];
  if (call.durationMs !== null) {
    parts.push(formatRunDuration(call.durationMs));
  }
  if (call.finishReason) {
    parts.push(call.finishReason);
  }
  if (call.error) {
    parts.push(call.error);
  }
  return parts.join(' · ');
}

function ToolTraceRow({ call }: { call: WorkflowLlmToolCall }) {
  const error = call.error?.trim() ?? '';
  return (
    <div
      className="flex min-w-0 items-center gap-1.5 font-mono text-[10px] leading-4"
      title={toolTitle(call)}
    >
      <WrenchIcon aria-hidden="true" className="size-2.5 shrink-0 text-muted-foreground/80" />
      <span className="truncate text-foreground/90">{call.name}</span>
      <span
        className={cn('inline-flex shrink-0 items-center gap-1', toolCallStatusClass(call.status))}
      >
        <span aria-hidden="true" className="size-1 rounded-full bg-current" />
        {call.status}
      </span>
      {call.durationMs === null ? null : (
        <span className="shrink-0 text-muted-foreground tabular-nums">
          {formatRunDuration(call.durationMs)}
        </span>
      )}
      {error.length === 0 ? null : (
        <span className="truncate text-destructive" title={error}>
          {error}
        </span>
      )}
    </div>
  );
}

function CallTraceRow({
  call,
  tools,
}: {
  call: WorkflowLlmCall;
  tools: readonly WorkflowLlmToolCall[];
}) {
  const failed = call.status === 'failed';
  const error = call.error?.trim() ?? '';
  const finishLabel =
    call.finishReason && call.finishReason !== 'stop' && call.finishReason !== 'tool-calls'
      ? call.finishReason
      : null;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div
        className="flex min-w-0 items-center gap-1.5 font-mono text-[10px] leading-4"
        title={callTitle(call)}
      >
        <span
          className={cn(
            'shrink-0 rounded px-1 font-mono text-[9px] tabular-nums',
            failed
              ? 'bg-destructive/10 text-destructive'
              : 'bg-background/80 text-muted-foreground',
          )}
        >
          #{call.index + 1}
        </span>
        <span className={cn('truncate', failed ? 'text-destructive' : 'text-foreground/90')}>
          {call.model ?? 'default'}
        </span>
        {call.status === 'running' ? (
          <span className="shrink-0 text-[9px] text-live">running</span>
        ) : null}
        {finishLabel === null ? null : (
          <span className="shrink-0 rounded bg-status-warn/15 px-1 text-[9px] text-status-warn">
            {finishLabel}
          </span>
        )}
        <span className="ml-auto shrink-0 text-muted-foreground tabular-nums">
          {formatCompactCount(call.promptTokens)}→{formatCompactCount(call.outputTokens)} tok
        </span>
        {call.durationMs === null ? null : (
          <span className="shrink-0 text-muted-foreground tabular-nums">
            {formatRunDuration(call.durationMs)}
          </span>
        )}
      </div>
      {failed && error.length > 0 ? (
        <p className="break-words pl-7 font-mono text-[10px] text-destructive leading-4">{error}</p>
      ) : null}
      {tools.length === 0 ? null : (
        <div className="ml-2 flex min-w-0 flex-col gap-0.5 border-border/50 border-l pl-2.5">
          {tools.map((tool) => (
            <ToolTraceRow key={tool.toolCallId} call={tool} />
          ))}
        </div>
      )}
    </div>
  );
}

export function TimelineLlmCalls({ orgId, runId, entry }: TimelineLlmCallsProps) {
  const active =
    entry.status === 'running' || entry.status === 'waiting' || entry.status === 'waiting_capacity';
  const attempt = Math.max(entry.attempt, 1) || 1;
  const query = useWorkflowLlmStepExecution({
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
  const callIndexes = new Set(data.llmCalls.map((call) => call.index));
  const toolsByCall = new Map<number, WorkflowLlmToolCall[]>();
  const orphanTools: WorkflowLlmToolCall[] = [];
  for (const tool of data.toolCalls) {
    if (tool.callIndex === undefined || !callIndexes.has(tool.callIndex)) {
      orphanTools.push(tool);
      continue;
    }
    const list = toolsByCall.get(tool.callIndex) ?? [];
    list.push(tool);
    toolsByCall.set(tool.callIndex, list);
  }
  return (
    <div
      className="flex min-w-0 flex-col gap-2 border-border/40 border-t bg-muted/10 py-1.5 pr-3"
      style={{ paddingLeft: 36 + Math.min(entry.depth, 4) * 8 }}
      data-testid={`run-timeline-llm-${entry.stepId}`}
    >
      {data.llmCalls.map((call) => (
        <CallTraceRow
          key={`llm:${call.index}:${call.startedAt ?? ''}`}
          call={call}
          tools={toolsByCall.get(call.index) ?? []}
        />
      ))}
      {orphanTools.length === 0 ? null : (
        <div className="flex min-w-0 flex-col gap-0.5">
          {orphanTools.map((tool) => (
            <ToolTraceRow key={tool.toolCallId} call={tool} />
          ))}
        </div>
      )}
    </div>
  );
}
