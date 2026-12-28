import type { Logger } from '@harnesys/brix';
import { isClientAbortError } from '@harnesys/brix';
import { SSE_KEEP_ALIVE_MS } from '@harnesys/studio-shared';
import type { RunLifecycleStore, SessionEvent } from 'harnesys';

function isRunEndFrame(event: SessionEvent): boolean {
  return (
    event.type === 'done' ||
    event.type === 'error' ||
    event.type === 'ask' ||
    event.type === 'run.completed' ||
    event.type === 'run.failed' ||
    event.type === 'run.cancelled'
  );
}

function writeSse(
  controller: ReadableStreamDefaultController<Uint8Array>,
  encoder: TextEncoder,
  event: string,
  data: string,
  id?: string,
): boolean {
  try {
    const idLine = id !== undefined ? `id: ${id}\n` : '';
    controller.enqueue(encoder.encode(`${idLine}event: ${event}\ndata: ${data}\n\n`));
    return true;
  } catch {
    return false;
  }
}

interface RunEventPumpContext {
  controller: ReadableStreamDefaultController<Uint8Array>;
  encoder: TextEncoder;
  runId: string;
  iterator: AsyncIterator<SessionEvent>;
  lifecycle: RunLifecycleStore;
  isClosed: () => boolean;
  onWriteError: () => void;
}

async function emitPausedFrame(ctx: RunEventPumpContext): Promise<void> {
  if (ctx.isClosed()) {
    return;
  }
  const rec = await ctx.lifecycle.get(ctx.runId);
  if (!rec || ctx.isClosed()) {
    return;
  }
  const ok = writeSse(
    ctx.controller,
    ctx.encoder,
    'run-paused',
    JSON.stringify({ runId: ctx.runId, status: rec.status }),
  );
  if (!ok) {
    ctx.onWriteError();
  }
}

async function pumpRunEvents(ctx: RunEventPumpContext): Promise<void> {
  while (!ctx.isClosed()) {
    const next = await ctx.iterator.next();
    if (next.done || ctx.isClosed()) {
      break;
    }
    const ev = next.value;
    const ok = writeSse(
      ctx.controller,
      ctx.encoder,
      ev.type,
      JSON.stringify(ev),
      String(ev.seq ?? 0),
    );
    if (!ok) {
      ctx.onWriteError();
      return;
    }
    if (!isRunEndFrame(ev)) {
      continue;
    }
    const rec = await ctx.lifecycle.get(ctx.runId);
    if (ctx.isClosed() || rec?.status !== 'running') {
      break;
    }
  }
  await emitPausedFrame(ctx);
}

export function streamRunSse(
  runId: string,
  events: AsyncIterable<SessionEvent>,
  lifecycle: RunLifecycleStore,
  log: Logger,
  signal?: AbortSignal,
): Response {
  let stopStream: (() => void) | undefined;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder();
      const iterator = events[Symbol.asyncIterator]();
      let closed = false;
      let iteratorClosed = false;
      let keepAlive: ReturnType<typeof setInterval> | undefined;

      const closeIterator = () => {
        if (iteratorClosed) {
          return;
        }
        iteratorClosed = true;
        if (!iterator.return) {
          return;
        }
        try {
          void Promise.resolve(iterator.return()).catch(() => {});
        } catch {
          // iterator already closed
        }
      };

      const terminate = () => {
        if (closed) {
          return;
        }
        closed = true;
        if (keepAlive !== undefined) {
          clearInterval(keepAlive);
          keepAlive = undefined;
        }
        signal?.removeEventListener('abort', terminate);
        closeIterator();
        try {
          controller.close();
        } catch {
          // already closed
        }
      };
      stopStream = terminate;

      if (signal?.aborted) {
        terminate();
        return;
      }

      signal?.addEventListener('abort', terminate, { once: true });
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

      void (async () => {
        try {
          await pumpRunEvents({
            controller,
            encoder,
            runId,
            iterator,
            lifecycle,
            isClosed: () => closed,
            onWriteError: terminate,
          });
        } catch (error) {
          if (closed || isClientAbortError(error)) {
            log.debug({ runId }, 'run event stream aborted by client disconnect');
          } else {
            log.error({ err: error, runId }, 'run event stream failed');
          }
        } finally {
          terminate();
        }
      })();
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
