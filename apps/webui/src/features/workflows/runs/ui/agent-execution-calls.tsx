import type { WorkflowAgentLlmCall, WorkflowAgentToolCall } from '@harnesys/contracts';
import type { ReactNode } from 'react';
import { formatLlmCallSummary, toolCallStatusClass } from '../model/agent-execution-format';
import { formatRunDuration } from '../model/run-format';
import { RunJsonBlock } from './run-json-block';

export function AgentLlmCalls({
  calls,
  emptyLabel,
}: {
  calls: readonly WorkflowAgentLlmCall[];
  emptyLabel: string;
}) {
  if (calls.length === 0) {
    return <p className="text-muted-foreground text-xs">{emptyLabel}</p>;
  }
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      {calls.map((call) => {
        const text = call.text?.trim() ?? '';
        const error = call.error?.trim() ?? '';
        const reasoning = call.reasoning?.trim() ?? '';
        let body: ReactNode;
        if (text.length > 0) {
          body = (
            <>
              <p className="font-medium text-[11px] text-muted-foreground">Text</p>
              <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md border bg-muted/30 p-2 font-mono text-[11px] leading-4">
                {call.text}
              </pre>
            </>
          );
        } else if (error.length === 0 && reasoning.length === 0) {
          body = <p className="text-muted-foreground text-xs">No text recorded.</p>;
        } else {
          body = null;
        }
        return (
          <details
            key={`${call.index}:${call.startedAt ?? ''}`}
            className="min-w-0 rounded-md border text-xs"
            data-testid={`workflow-llm-call-${call.index}`}
          >
            <summary className="cursor-pointer break-words px-2 py-1 font-mono text-[11px] leading-4 marker:text-muted-foreground">
              {formatLlmCallSummary(call)}
            </summary>
            <div className="flex min-w-0 flex-col gap-1.5 border-t p-2">
              {error.length > 0 ? (
                <>
                  <p className="font-medium text-[11px] text-destructive">Error</p>
                  <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md border border-destructive/40 bg-destructive/5 p-2 font-mono text-[11px] text-destructive leading-4">
                    {call.error}
                  </pre>
                </>
              ) : null}
              {reasoning.length > 0 ? (
                <>
                  <p className="font-medium text-[11px] text-muted-foreground">Reasoning</p>
                  <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md border bg-muted/30 p-2 font-mono text-[11px] leading-4">
                    {call.reasoning}
                  </pre>
                </>
              ) : null}
              {body}
            </div>
          </details>
        );
      })}
    </div>
  );
}

export function AgentToolCalls({
  calls,
  emptyLabel,
}: {
  calls: readonly WorkflowAgentToolCall[];
  emptyLabel: string;
}) {
  if (calls.length === 0) {
    return <p className="text-muted-foreground text-xs">{emptyLabel}</p>;
  }
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      {calls.map((call) => {
        const error = call.error?.trim() ?? '';
        return (
          <details
            key={call.toolCallId}
            className="min-w-0 rounded-md border text-xs"
            data-testid={`workflow-tool-call-${call.toolCallId}`}
          >
            <summary className="flex cursor-pointer flex-wrap items-center gap-x-1 gap-y-0.5 px-2 py-1 font-mono text-[11px] leading-4 marker:text-muted-foreground">
              <span className="break-all font-medium">{call.name}</span>
              <span aria-hidden="true">·</span>
              <span className={toolCallStatusClass(call.status)}>{call.status}</span>
              {call.durationMs === null ? null : (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{formatRunDuration(call.durationMs)}</span>
                </>
              )}
            </summary>
            <div className="flex min-w-0 flex-col gap-1.5 border-t p-2">
              <p className="font-medium text-[11px] text-muted-foreground">Input</p>
              <RunJsonBlock
                value={call.input}
                emptyLabel="No arguments recorded."
                maxHeightClass="max-h-48"
              />
              <p className="font-medium text-[11px] text-muted-foreground">Output</p>
              <RunJsonBlock
                value={call.output}
                emptyLabel="No result recorded."
                maxHeightClass="max-h-48"
              />
              {error.length === 0 ? null : (
                <>
                  <p className="font-medium text-[11px] text-destructive">Error</p>
                  <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md border border-destructive/40 bg-destructive/5 p-2 font-mono text-[11px] text-destructive leading-4">
                    {call.error}
                  </pre>
                </>
              )}
            </div>
          </details>
        );
      })}
    </div>
  );
}
