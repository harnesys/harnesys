import { WORKFLOW_RUN_SSE_EVENT, type WorkflowRunSseFrame } from '@harnesys/contracts';
import type { WorkflowEventRepositoryPort } from '../../domain/workflow/run/workflow-event-repository.port.ts';
import type { WorkflowEventRecord } from '../../domain/workflow/run/workflow-run.ts';

const EVENT_BATCH = 500;

export interface WorkflowRunSseEventSource {
  encoder: TextEncoder;
  orgId: string;
  runId: string;
  events: WorkflowEventRepositoryPort;
}

export function writeSse(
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

export function writeResync(
  controller: ReadableStreamDefaultController<Uint8Array>,
  source: WorkflowRunSseEventSource,
  latestSeq: number,
  reason: 'ahead' | 'gap',
): void {
  writeSse(controller, source.encoder, {
    kind: 'resync',
    runId: source.runId,
    latestSeq,
    reason,
  });
}

type BatchOutcome = { kind: 'events'; cursor: number } | { kind: 'gap' };

function emitBatch(
  controller: ReadableStreamDefaultController<Uint8Array>,
  source: WorkflowRunSseEventSource,
  batch: readonly WorkflowEventRecord[],
  startCursor: number,
): BatchOutcome {
  let cursor = startCursor;
  for (const event of batch) {
    if (event.seq > cursor + 1) {
      return { kind: 'gap' };
    }
    if (event.seq <= cursor) {
      continue;
    }
    writeSse(
      controller,
      source.encoder,
      {
        kind: 'event',
        runId: source.runId,
        event,
      },
      String(event.seq),
    );
    cursor = event.seq;
  }
  return { kind: 'events', cursor };
}

type FlushStep = { kind: 'return'; cursor: number } | { kind: 'continue'; cursor: number };

async function flushOneBatch(
  controller: ReadableStreamDefaultController<Uint8Array>,
  source: WorkflowRunSseEventSource,
  startCursor: number,
  drainRemaining: boolean,
): Promise<FlushStep> {
  const batch = await source.events.listAfter(source.runId, startCursor, EVENT_BATCH, source.orgId);
  const latestSeq = await source.events.latestSeq(source.runId, source.orgId);
  if (batch.length === 0) {
    if (startCursor < latestSeq) {
      writeResync(controller, source, latestSeq, 'gap');
      return { kind: 'return', cursor: latestSeq };
    }
    return { kind: 'return', cursor: startCursor };
  }
  const emitted = emitBatch(controller, source, batch, startCursor);
  if (emitted.kind === 'gap') {
    writeResync(controller, source, latestSeq, 'gap');
    return { kind: 'return', cursor: latestSeq };
  }
  if (batch.length < EVENT_BATCH) {
    return { kind: 'return', cursor: emitted.cursor };
  }
  return { kind: drainRemaining ? 'continue' : 'return', cursor: emitted.cursor };
}

export async function flushWorkflowRunEvents(
  controller: ReadableStreamDefaultController<Uint8Array>,
  source: WorkflowRunSseEventSource,
  startCursor: number,
  drainRemaining: boolean,
): Promise<number> {
  let cursor = startCursor;
  for (;;) {
    const step = await flushOneBatch(controller, source, cursor, drainRemaining);
    if (step.kind === 'return') {
      return step.cursor;
    }
    cursor = step.cursor;
  }
}
