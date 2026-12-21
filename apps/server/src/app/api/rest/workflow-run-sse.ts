import type { Logger } from '@harnesys/brix';
import {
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
  type WorkflowRunRecord,
} from '../../domain/workflow/run/workflow-run.ts';
import type { WorkflowRunRepositoryPort } from '../../domain/workflow/run/workflow-run-repository.port.ts';
import type { WorkflowRuntimeEventsPort } from '../../domain/workflow/run/workflow-runtime-events.port.ts';
import type { WorkflowStepRepositoryPort } from '../../domain/workflow/run/workflow-step-repository.port.ts';
import {
  flushWorkflowRunEvents,
  type WorkflowRunSseEventSource,
  writeResync,
  writeSse,
} from './workflow-run-sse.events.ts';

const DEFAULT_POLL_MS = 500;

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
  const source: WorkflowRunSseEventSource = {
    encoder,
    orgId: input.orgId,
    runId: input.runId,
    events: input.events,
  };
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

  async function openStream(
    controller: ReadableStreamDefaultController<Uint8Array>,
  ): Promise<number | null> {
    const run = await input.runs.find(input.orgId, input.runId);
    if (run === undefined) {
      return null;
    }
    const [stepRows, tasks] = await Promise.all([
      input.steps.listByRun(input.runId),
      input.humanTasks.listByRun(input.orgId, input.runId),
    ]);
    writeSse(controller, encoder, {
      kind: 'snapshot',
      run: toWorkflowRunPublic(run),
      steps: stepRows.map((step) => toWorkflowStepPublic(step)),
      humanTasks: tasks,
    });
    return await syncInitialCursor(controller, parseCursor(input));
  }

  async function syncInitialCursor(
    controller: ReadableStreamDefaultController<Uint8Array>,
    cursor: number,
  ): Promise<number> {
    const latestSeq = await input.events.latestSeq(input.runId, input.orgId);
    if (cursor > latestSeq) {
      writeResync(controller, source, latestSeq, 'ahead');
      return latestSeq;
    }
    return await flushWorkflowRunEvents(controller, source, cursor, false);
  }

  async function finishTerminal(
    controller: ReadableStreamDefaultController<Uint8Array>,
    run: WorkflowRunRecord,
    cursor: number,
  ): Promise<void> {
    await flushWorkflowRunEvents(controller, source, cursor, true);
    const status = terminalStatusOf(run.status);
    writeSse(controller, encoder, settledFrameOf(run, status));
  }

  async function waitForNextChange(
    controller: ReadableStreamDefaultController<Uint8Array>,
    cursor: number,
  ): Promise<number | null> {
    const current = await input.runs.find(input.orgId, input.runId);
    if (current === undefined) {
      return null;
    }
    if (isTerminalStatus(current.status)) {
      await finishTerminal(controller, current, cursor);
      return null;
    }
    if (!input.follow) {
      return null;
    }
    await waitForWake();
    if (closed) {
      return null;
    }
    return await flushWorkflowRunEvents(controller, source, cursor, false);
  }

  async function followStream(
    controller: ReadableStreamDefaultController<Uint8Array>,
    startCursor: number,
  ): Promise<void> {
    let cursor = startCursor;
    while (!closed) {
      const next = await waitForNextChange(controller, cursor);
      if (next === null) {
        return;
      }
      cursor = next;
    }
  }

  async function pump(controller: ReadableStreamDefaultController<Uint8Array>): Promise<void> {
    const cursor = await openStream(controller);
    if (cursor === null) {
      return;
    }
    await followStream(controller, cursor);
  }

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
}

function settledFrameOf(
  run: WorkflowRunRecord,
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
