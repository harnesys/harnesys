import type { WorkflowLlmCall, WorkflowLlmToolCall } from '@harnesys/contracts';
import { WrenchIcon } from 'lucide-react';
import { cn } from '@/shared/lib/utils';
import { toolCallStatusClass } from '../model/agent-execution-format';
import { formatCompactCount, formatRunDuration, formatWorkflowUsd } from '../model/run-format';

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
  if (call.costUsd !== null) {
    parts.push(formatWorkflowUsd(call.costUsd));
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
        {call.costUsd === null ? null : (
          <span className="shrink-0 text-muted-foreground tabular-nums">
            {formatWorkflowUsd(call.costUsd)}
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

function traceTime(value: string | null | undefined): number | null {
  if (value === null || value === undefined || value.length === 0) {
    return null;
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

// Tools without an explicit callIndex are interleaved by timestamp: each tool
// attaches to the LLM call that preceded it, so the trace reads in real order
// (LLM #1 -> its tools -> LLM #2 -> its tools ...).
function ownerCallIndex(
  tool: WorkflowLlmToolCall,
  calls: readonly WorkflowLlmCall[],
  callTimes: readonly (number | null)[],
): number | undefined {
  const toolTime = traceTime(tool.at);
  let preceding: number | undefined;
  let following: number | undefined;
  for (let i = 0; i < calls.length; i += 1) {
    const call = calls[i];
    const callTime = callTimes[i];
    if (call === undefined || callTime === null) {
      continue;
    }
    if (toolTime !== null && callTime <= toolTime) {
      preceding = call.index;
    } else if (toolTime !== null && following === undefined) {
      following = call.index;
    }
  }
  return preceding ?? following ?? calls[calls.length - 1]?.index;
}

export function TimelineTraceCalls({
  llmCalls,
  toolCalls,
  testId,
  paddingLeft = 0,
}: {
  llmCalls: readonly WorkflowLlmCall[];
  toolCalls: readonly WorkflowLlmToolCall[];
  testId: string;
  paddingLeft?: number;
}) {
  if (llmCalls.length === 0 && toolCalls.length === 0) {
    return null;
  }
  const callIndexes = new Set(llmCalls.map((call) => call.index));
  const callTimes = llmCalls.map((call) => traceTime(call.startedAt));
  const toolsByCall = new Map<number, WorkflowLlmToolCall[]>();
  const orphanTools: WorkflowLlmToolCall[] = [];
  for (const tool of toolCalls) {
    const owner =
      tool.callIndex !== undefined && callIndexes.has(tool.callIndex)
        ? tool.callIndex
        : ownerCallIndex(tool, llmCalls, callTimes);
    if (owner === undefined) {
      orphanTools.push(tool);
      continue;
    }
    const list = toolsByCall.get(owner) ?? [];
    list.push(tool);
    toolsByCall.set(owner, list);
  }
  return (
    <div
      className="flex min-w-0 flex-col gap-2 border-border/40 border-t bg-muted/10 py-1.5 pr-3"
      style={{ paddingLeft }}
      data-testid={testId}
    >
      {llmCalls.map((call) => (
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
