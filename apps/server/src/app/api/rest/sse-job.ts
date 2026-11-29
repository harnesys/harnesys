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

function errorPayload(
  error: unknown,
  fallbackMessage: string,
): { message: string; errorCode?: string } {
  const message = error instanceof Error && error.message ? error.message : fallbackMessage;
  const errorCode = (error as { errorCode?: unknown }).errorCode;
  return typeof errorCode === 'string' ? { message, errorCode } : { message };
}

export function streamJobSse(
  resultEvent: string,
  fallbackMessage: string,
  run: (emit: SseEmitter) => Promise<unknown>,
): Response {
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
          writeFrame(
            controller,
            encoder,
            'error',
            JSON.stringify(errorPayload(error, fallbackMessage)),
          );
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
