import type { GetWorkflowAgentStepExecutionResponse } from '@harnesys/contracts';
import type { ReactNode } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { Spinner } from '@/shared/ui/spinner';
import { TimelineTraceCalls } from './run-timeline-trace-calls';

export interface WorkflowStepTranscriptDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  label: string;
  runId: string;
  pathKey: string;
  attempt: number;
  data: GetWorkflowAgentStepExecutionResponse | undefined;
  loading: boolean;
  error: unknown;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) {
    return error.message;
  }
  return 'Could not load the step transcript.';
}

function TranscriptSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-1.5 border-border/50 border-b py-3 first:pt-0 last:border-b-0 last:pb-0">
      <h4 className="font-medium text-[11px] text-muted-foreground uppercase tracking-wide">
        {title}
      </h4>
      {children}
    </section>
  );
}

function TranscriptPre({ text }: { text: string }) {
  return (
    <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md border bg-muted/30 p-2 font-mono text-[11px] leading-4">
      {text}
    </pre>
  );
}

export function WorkflowStepTranscriptDialog({
  open,
  onOpenChange,
  label,
  runId,
  pathKey,
  attempt,
  data,
  loading,
  error,
}: WorkflowStepTranscriptDialogProps) {
  const transcript = data?.transcript;
  const userPrompt = transcript?.userPrompt?.trim() ?? '';
  const finalText = transcript?.finalText?.trim() ?? '';
  let stateNotice: ReactNode;
  if (loading) {
    stateNotice = (
      <p className="flex items-center gap-1.5 text-muted-foreground text-xs">
        <Spinner className="size-3" />
        Loading step transcript…
      </p>
    );
  } else if (error !== null && error !== undefined) {
    stateNotice = <p className="break-words text-destructive text-xs">{errorMessage(error)}</p>;
  } else {
    stateNotice = <p className="text-muted-foreground text-xs">No transcript recorded yet.</p>;
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex max-h-[85vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl"
        data-testid="workflow-step-transcript-dialog"
      >
        <DialogHeader className="shrink-0 border-b px-4 py-3 pr-10">
          <DialogTitle className="truncate">Step transcript · {label}</DialogTitle>
          <DialogDescription>
            Read-only view of the hidden transcript for this agent step attempt.
          </DialogDescription>
        </DialogHeader>
        <div
          className="min-h-0 flex-1 overflow-y-auto px-4 py-3"
          data-testid="workflow-step-transcript"
        >
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-b py-3 font-mono text-[11px] first:pt-0">
            <dt className="text-muted-foreground">Run</dt>
            <dd className="min-w-0 break-all">{runId.length === 0 ? '—' : runId}</dd>
            <dt className="text-muted-foreground">Path</dt>
            <dd className="min-w-0 break-all">{pathKey}</dd>
            <dt className="text-muted-foreground">Attempt</dt>
            <dd>{attempt}</dd>
            <dt className="text-muted-foreground">Status</dt>
            <dd>{transcript?.status ?? '—'}</dd>
            {transcript?.threadId === null || transcript?.threadId === undefined ? null : (
              <>
                <dt className="text-muted-foreground">Thread</dt>
                <dd className="min-w-0 break-all">{transcript.threadId}</dd>
              </>
            )}
            {transcript?.childRunId === null || transcript?.childRunId === undefined ? null : (
              <>
                <dt className="text-muted-foreground">Child run</dt>
                <dd className="min-w-0 break-all">{transcript.childRunId}</dd>
              </>
            )}
          </dl>
          {data === undefined ? (
            <div className="py-3">{stateNotice}</div>
          ) : (
            <div className="flex min-w-0 flex-col pt-3">
              <TranscriptSection title="User prompt">
                {userPrompt.length === 0 ? (
                  <p className="text-muted-foreground text-xs">No user prompt recorded.</p>
                ) : (
                  <TranscriptPre text={transcript?.userPrompt ?? ''} />
                )}
              </TranscriptSection>
              <TranscriptSection
                title={`Execution trace (${data.llmCalls.length + data.toolCalls.length})`}
              >
                {data.llmCalls.length === 0 && data.toolCalls.length === 0 ? (
                  <p className="text-muted-foreground text-xs">No model or tool calls recorded.</p>
                ) : (
                  <TimelineTraceCalls
                    llmCalls={data.llmCalls}
                    toolCalls={data.toolCalls}
                    testId="workflow-transcript-trace"
                  />
                )}
              </TranscriptSection>
              <TranscriptSection title="Final answer">
                {finalText.length === 0 ? (
                  <p className="text-muted-foreground text-xs">No final answer recorded.</p>
                ) : (
                  <TranscriptPre text={transcript?.finalText ?? ''} />
                )}
              </TranscriptSection>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
