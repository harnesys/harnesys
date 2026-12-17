import { isClientAbortError, type Logger } from '@harnesys/brix';
import type { EvalEventFrame } from '@harnesys/contracts';
import { SSE_KEEP_ALIVE_MS } from '@harnesys/studio-shared';

interface PumpContext {
  benchId: string;
  log: Logger;
  isClosed: () => boolean;
}

function writeEvalEvent(
  controller: ReadableStreamDefaultController<Uint8Array>,
  encoder: TextEncoder,
  frame: EvalEventFrame,
): void {
  try {
    controller.enqueue(
      encoder.encode(`id: ${frame.seq}\nevent: eval.event\ndata: ${JSON.stringify(frame)}\n\n`),
    );
  } catch {
    // stream already closed
  }
}

function reportStreamError(error: unknown, benchId: string, log: Logger): void {
  if (isClientAbortError(error)) {
    log.debug({ benchId }, 'eval event stream aborted by client disconnect');
  } else {
    log.error({ err: error, benchId }, 'eval event stream failed');
  }
}

async function pumpEvalEvents(
  controller: ReadableStreamDefaultController<Uint8Array>,
  encoder: TextEncoder,
  iterator: AsyncIterator<EvalEventFrame>,
  context: PumpContext,
): Promise<void> {
  try {
    while (!context.isClosed()) {
      const next = await iterator.next();
      if (next.done || context.isClosed()) {
        return;
      }
      writeEvalEvent(controller, encoder, next.value);
    }
  } catch (error) {
    reportStreamError(error, context.benchId, context.log);
  }
}

export function parseEventsCursor(header: string | undefined, queryFromSeq: number): number {
  const raw = header?.trim() ?? '';
  if (!raw) {
    return queryFromSeq;
  }
  if (!/^\d+$/.test(raw)) {
    return 0;
  }
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) ? parsed : 0;
}

export function streamEvalSse(
  benchId: string,
  events: AsyncIterable<EvalEventFrame>,
  signal: AbortSignal,
  log: Logger,
): Response {
  let stopStream: (() => void) | undefined;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder();
      const iterator = events[Symbol.asyncIterator]();
      let activeIterator: AsyncIterator<EvalEventFrame> | undefined = iterator;
      let closed = false;
      let keepAlive: ReturnType<typeof setInterval> | undefined;

      const closeIterator = () => {
        const current = activeIterator;
        activeIterator = undefined;
        if (!current?.return) {
          return;
        }
        try {
          void Promise.resolve(current.return()).catch(() => {});
        } catch {
          // iterator already closed
        }
      };

      const terminate = () => {
        if (closed) {
          return;
        }
        closed = true;
        if (keepAlive) {
          clearInterval(keepAlive);
        }
        signal.removeEventListener('abort', terminate);
        closeIterator();
        try {
          controller.close();
        } catch {
          // stream already closed
        }
      };
      stopStream = terminate;

      if (signal.aborted) {
        terminate();
        return;
      }

      signal.addEventListener('abort', terminate, { once: true });
      keepAlive = setInterval(() => {
        if (closed) {
          return;
        }
        try {
          controller.enqueue(encoder.encode(':\n\n'));
        } catch {
          terminate();
        }
      }, SSE_KEEP_ALIVE_MS);

      void pumpEvalEvents(controller, encoder, iterator, {
        benchId,
        log,
        isClosed: () => closed,
      }).finally(terminate);
    },
    cancel() {
      stopStream?.();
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
