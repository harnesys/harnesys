import type { Logger } from '@harnesys/brix';
import {
  WORKFLOW_RUN_SSE_EVENT,
  type WorkflowOutcome,
  type WorkflowRunSseFrame,
  type WorkflowTerminalRunStatus,
  workflowOutcomeOfRunStatus,
} from '@harnesys/contracts';
import { SSE_KEEP_ALIVE_MS } from '@harnesys/studio-shared';
import type { WorkflowEventRepositoryPort } from '../../domain/workflow/run/workflow-event-repository.port.ts';
import type { WorkflowHumanTaskRepositoryPort } from '../../domain/workflow/run/workflow-human-task-repository.port.ts';
import {
  toWorkflowRunPublic,
  toWorkflowStepPublic,
} from '../../domain/workflow/run/workflow-run.ts';
import type { WorkflowRunRepositoryPort } from '../../domain/workflow/run/workflow-run-repository.port.ts';
import type { WorkflowRuntimeEventsPort } from '../../domain/workflow/run/workflow-runtime-events.port.ts';
import type { WorkflowStepRepositoryPort } from '../../domain/workflow/run/workflow-step-repository.port.ts';

const DEFAULT_POLL_MS = 500;
const EVENT_BATCH = 500;

export interface WorkflowRunSseStreamInput {
  orgId: string;
  runId: string;
  fromSeq?: number;
  lastEventId?: string;
  follow: boolean;
  runs: WorkflowRunRepositoryPort;
  steps: WorkflowStepRepositoryPort;
  humanTasks: WorkflowHumanTaskRepositoryPort;
  events: WorkflowEventRepositoryPort;
  runtimeEvents?: WorkflowRuntimeEventsPort;
  log: Logger;
  pollMs?: number;
  keepAliveMs?: number;
}

function writeSse(
  controller: ReadableStreamDefaultController<Uint8Array>,
  encoder: TextEncoder,
  frame: WorkflowRunSseFrame,
  id?: string,
): void {
  try {
    const idLine = id === undefined ? '' : `id: ${id}\n`;
    controller.enqueue(
      encoder.encode(
        `${idLine}event: ${WORKFLOW_RUN_SSE_EVENT}\ndata: ${JSON.stringify(frame)}\n\n`,
      ),
    );
  } catch {
    // stream already closed
  }
}

function parseCursor(input: WorkflowRunSseStreamInput): number {
  if (input.fromSeq !== undefined && Number.isInteger(input.fromSeq) && input.fromSeq >= 0) {
    return input.fromSeq;
  }
  const header = input.lastEventId?.trim() ?? '';
  if (header.length > 0) {
    const value = Number(header);
    if (Number.isInteger(value) && value >= 0) {
      return value;
    }
  }
  return 0;
}

function terminalStatusOf(status: string): WorkflowTerminalRunStatus {
  if (
    status === 'completed' ||
    status === 'failed' ||
    status === 'cancelled' ||
    status === 'timeout'
  ) {
    return status;
  }
  return 'failed';
}

function outcomeOf(
  runOutcome: WorkflowOutcome | null,
  status: WorkflowTerminalRunStatus,
): WorkflowOutcome {
  return runOutcome ?? workflowOutcomeOfRunStatus(status) ?? 'failed';
}

export function streamWorkflowRunSse(input: WorkflowRunSseStreamInput): Response {
  const encoder = new TextEncoder();
  const pollMs = input.pollMs ?? DEFAULT_POLL_MS;
  const keepAliveMs = input.keepAliveMs ?? SSE_KEEP_ALIVE_MS;
  let keepAlive: ReturnType<typeof setInterval> | undefined;
  let closed = false;
  let unsubscribe: (() => void) | undefined;
  let wake: (() => void) | null = null;
  let abortWait: (() => void) | null = null;

  const signalWake = (): void => {
    const resolve = wake;
    wake = null;
    abortWait = null;
    resolve?.();
  };
  const waitForWake = (): Promise<void> =>
    new Promise<void>((resolve) => {
      if (closed) {
        resolve();
        return;
      }
      const timer = setTimeout(() => {
        wake = null;
        abortWait = null;
        resolve();
      }, pollMs);
      wake = () => {
        clearTimeout(timer);
        resolve();
      };
      abortWait = () => {
        clearTimeout(timer);
        resolve();
      };
    });

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      keepAlive = setInterval(() => {
        if (closed) {
          return;
        }
        try {
          controller.enqueue(encoder.encode(':\n\n'));
        } catch {
          closed = true;
        }
      }, keepAliveMs);
      if (input.follow && input.runtimeEvents !== undefined) {
        unsubscribe = input.runtimeEvents.subscribe((event) => {
          if (event.orgId === input.orgId && event.run.id === input.runId) {
            signalWake();
          }
        });
      }
      void (async () => {
        try {
          await pump(controller);
        } catch (error) {
          input.log.warn(
            {
              orgId: input.orgId,
              runId: input.runId,
              error: error instanceof Error ? error.message : String(error),
            },
            'workflow run SSE stream failed',
          );
        } finally {
          closed = true;
          abortWait?.();
          if (keepAlive !== undefined) {
            clearInterval(keepAlive);
          }
          unsubscribe?.();
          try {
            controller.close();
          } catch {
            // already closed
          }
        }
      })();
    },
    cancel() {
      closed = true;
      abortWait?.();
      if (keepAlive !== undefined) {
        clearInterval(keepAlive);
      }
      unsubscribe?.();
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });

  async function pump(controller: ReadableStreamDefaultController<Uint8Array>): Promise<void> {
    const run = await input.runs.find(input.orgId, input.runId);
    if (run === undefined) {
      return;
    }
    const [stepRows, tasks] = await Promise.all([
      input.steps.listByRun(input.runId),
      input.humanTasks.listByRun(input.orgId, input.runId),
    ]);
    let cursor = parseCursor(input);
    writeSse(controller, encoder, {
      kind: 'snapshot',
      run: toWorkflowRunPublic(run),
      steps: stepRows.map((step) => toWorkflowStepPublic(step)),
      humanTasks: tasks,
    });
    const initialLatest = await input.events.latestSeq(input.runId, input.orgId);
    if (cursor > initialLatest) {
      writeSse(controller, encoder, {
        kind: 'resync',
        runId: input.runId,
        latestSeq: initialLatest,
        reason: 'ahead',
      });
      cursor = initialLatest;
    } else {
      cursor = await flushEvents(controller, cursor, false);
    }
    for (;;) {
      if (closed) {
        return;
      }
      const current = await input.runs.find(input.orgId, input.runId);
      if (current === undefined) {
        return;
      }
      if (isTerminalStatus(current.status)) {
        cursor = await flushEvents(controller, cursor, true);
        const status = terminalStatusOf(current.status);
        writeSse(controller, encoder, settledFrameOf(current, status));
        return;
      }
      if (!input.follow) {
        return;
      }
      await waitForWake();
      if (closed) {
        return;
      }
      cursor = await flushEvents(controller, cursor, false);
    }
  }

  async function flushEvents(
    controller: ReadableStreamDefaultController<Uint8Array>,
    startCursor: number,
    drainRemaining: boolean,
  ): Promise<number> {
    let cursor = startCursor;
    for (;;) {
      const batch = await input.events.listAfter(input.runId, cursor, EVENT_BATCH, input.orgId);
      const latestSeq = await input.events.latestSeq(input.runId, input.orgId);
      if (batch.length === 0) {
        if (cursor < latestSeq) {
          writeSse(controller, encoder, {
            kind: 'resync',
            runId: input.runId,
            latestSeq,
            reason: 'gap',
          });
          return latestSeq;
        }
        return cursor;
      }
      const first = batch[0];
      if (first !== undefined && first.seq > cursor + 1) {
        writeSse(controller, encoder, {
          kind: 'resync',
          runId: input.runId,
          latestSeq,
          reason: 'gap',
        });
        return latestSeq;
      }
      for (const event of batch) {
        if (event.seq !== cursor + 1 && event.seq > cursor + 1) {
          writeSse(controller, encoder, {
            kind: 'resync',
            runId: input.runId,
            latestSeq,
            reason: 'gap',
          });
          return latestSeq;
        }
        if (event.seq <= cursor) {
          continue;
        }
        writeSse(
          controller,
          encoder,
          {
            kind: 'event',
            runId: input.runId,
            event,
          },
          String(event.seq),
        );
        cursor = event.seq;
      }
      if (batch.length < EVENT_BATCH) {
        return cursor;
      }
      if (drainRemaining) {
        continue;
      }
      return cursor;
    }
  }
}

function settledFrameOf(
  run: Parameters<typeof toWorkflowRunPublic>[0],
  status: WorkflowTerminalRunStatus,
): WorkflowRunSseFrame {
  return {
    kind: 'settled',
    runId: run.id,
    status,
    outcome: outcomeOf(run.outcome, status),
    run: toWorkflowRunPublic(run),
  };
}

function isTerminalStatus(status: string): boolean {
  return (
    status === 'completed' || status === 'failed' || status === 'cancelled' || status === 'timeout'
  );
}
