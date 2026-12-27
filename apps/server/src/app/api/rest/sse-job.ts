import {
  getContextValue,
  getRequestContext,
  mapToErrorResponse,
  TRACE_ID_KEY,
} from '@harnesys/brix';
import { SSE_KEEP_ALIVE_MS } from '@harnesys/studio-shared';

export type SseEmitter = (event: string, data: string) => void;

function writeFrame(
  controller: ReadableStreamDefaultController<Uint8Array>,
  encoder: TextEncoder,
  event: string,
  data: string,
): void {
  try {
    controller.enqueue(encoder.encode(`event: ${event}\ndata: ${data}\n\n`));
  } catch {
    // stream already closed
  }
}

export function sseErrorContext(): { path: string; traceId?: string } {
  const requestContext = getRequestContext();
  const path = requestContext ? new URL(requestContext.request.url).pathname : '';
  const storedTraceId = getContextValue<string>(TRACE_ID_KEY);
  const traceId = storedTraceId ?? requestContext?.request.headers.get('x-request-id') ?? undefined;
  return traceId === undefined ? { path } : { path, traceId };
}

export function sseErrorBody(
  error: unknown,
  args: { path: string; traceId?: string },
): ReturnType<typeof mapToErrorResponse> {
  return mapToErrorResponse(error, args);
}

export function streamJobSse(
  resultEvent: string,
  fallbackMessage: string,
  run: (emit: SseEmitter) => Promise<unknown>,
): Response {
  const errorContext = sseErrorContext();
  let keepAlive: ReturnType<typeof setInterval> | undefined;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder();
      const emit = (event: string, data: string) => writeFrame(controller, encoder, event, data);
      keepAlive = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(':\n\n'));
        } catch {
          // stream already closed
        }
      }, SSE_KEEP_ALIVE_MS);
      void (async () => {
        try {
          const result = await run(emit);
          writeFrame(controller, encoder, resultEvent, JSON.stringify(result));
        } catch (error) {
          const body = sseErrorBody(error, errorContext);
          const message =
            body.errorCode === 'INTERNAL_ERROR' && fallbackMessage
              ? { ...body, message: fallbackMessage }
              : body;
          writeFrame(controller, encoder, 'error', JSON.stringify(message));
        } finally {
          if (keepAlive) {
            clearInterval(keepAlive);
          }
          try {
            controller.close();
          } catch {
            // already closed
          }
        }
      })();
    },
    cancel() {
      if (keepAlive) {
        clearInterval(keepAlive);
      }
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
