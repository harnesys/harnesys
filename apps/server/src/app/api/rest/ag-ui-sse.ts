import type { Logger } from '@harnesys/brix';
import { isClientAbortError } from '@harnesys/brix';
import { SSE_KEEP_ALIVE_MS } from '@harnesys/studio-shared';
import type { RunLifecycleStore, SessionEvent } from 'harnesys';
import { type AgUiMapper, createAgUiMapper } from '../../application/ag-ui/ag-ui.mapper.ts';
import type { AgUiEvent } from '../../application/ag-ui/ag-ui.types.ts';

const SSE_HEADERS = {
  'Content-Type': 'text/event-stream; charset=utf-8',
  'Cache-Control': 'no-cache, no-transform',
  Connection: 'keep-alive',
  'X-Accel-Buffering': 'no',
} as const;

export interface AgUiSseInput {
  threadId: string;
  runId: string;
  harnessRunId: string;
  events: AsyncIterable<SessionEvent>;
  lifecycle: RunLifecycleStore;
  log: Logger;
  signal?: AbortSignal;
  onClientAbort?: () => Promise<void>;
}

class AgUiStream {
  private readonly mapper: AgUiMapper;
  private readonly iterator: AsyncIterator<SessionEvent>;
  private readonly encoder = new TextEncoder();
  private readonly abortWait: Promise<null>;
  private resolveAbort: (() => void) | undefined;
  private keepAlive: ReturnType<typeof setInterval> | undefined;
  private terminated = false;

  constructor(
    private readonly input: AgUiSseInput,
    private readonly controller: ReadableStreamDefaultController<Uint8Array>,
  ) {
    this.mapper = createAgUiMapper({ threadId: input.threadId, runId: input.runId });
    this.iterator = input.events[Symbol.asyncIterator]();
    this.abortWait = new Promise<null>((resolve) => {
      this.resolveAbort = () => resolve(null);
    });
  }

  open(): void {
    this.keepAlive = setInterval(() => {
      this.heartbeat();
    }, SSE_KEEP_ALIVE_MS);
    if (this.input.signal?.aborted === true) {
      this.terminate(true);
      return;
    }
    this.input.signal?.addEventListener('abort', this.onAbort, { once: true });
    void this.pump();
  }

  terminate = (cancelRun: boolean): void => {
    if (this.terminated) {
      return;
    }
    this.terminated = true;
    this.cleanup();
    this.resolveAbort?.();
    try {
      void Promise.resolve(this.iterator.return?.()).catch(() => {});
    } catch {
      // iterator already closed
    }
    if (cancelRun) {
      this.cancelUnderlyingRun();
    }
    this.close();
  };

  private readonly onAbort = (): void => {
    this.terminate(true);
  };

  private cancelUnderlyingRun(): void {
    if (this.input.onClientAbort === undefined) {
      return;
    }
    const logFailure = (error: unknown): void => {
      if (!isClientAbortError(error)) {
        this.input.log.warn(
          { err: error, runId: this.input.harnessRunId },
          'ag-ui client abort cancel failed',
        );
      }
    };
    try {
      void Promise.resolve(this.input.onClientAbort()).catch(logFailure);
    } catch (error) {
      logFailure(error);
    }
  }

  private heartbeat(): void {
    if (this.terminated) {
      return;
    }
    try {
      this.controller.enqueue(this.encoder.encode(':\n\n'));
    } catch {
      this.terminate(true);
    }
  }

  private cleanup(): void {
    if (this.keepAlive !== undefined) {
      clearInterval(this.keepAlive);
      this.keepAlive = undefined;
    }
    this.input.signal?.removeEventListener('abort', this.onAbort);
  }

  private close(): void {
    try {
      this.controller.close();
    } catch {
      // already closed
    }
  }

  private write(event: AgUiEvent): void {
    try {
      this.controller.enqueue(this.encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
    } catch {
      // stream already closed
    }
  }

  private async nextEvent(): Promise<SessionEvent | null> {
    const next = await Promise.race([this.iterator.next(), this.abortWait]);
    if (next === null || next.done) {
      return null;
    }
    return next.value;
  }

  private async pump(): Promise<void> {
    try {
      await this.runLoop();
    } catch (error) {
      this.handleError(error);
    } finally {
      if (!this.terminated) {
        this.terminated = true;
        this.cleanup();
        this.close();
      }
    }
  }

  private async runLoop(): Promise<void> {
    for (const event of this.mapper.start()) {
      this.write(event);
    }
    while (!this.terminated && !this.mapper.isClosed()) {
      const event = await this.nextEvent();
      if (event === null || this.terminated) {
        break;
      }
      for (const mapped of this.mapper.map(event)) {
        this.write(mapped);
      }
    }
    await this.finishRemaining();
  }

  private async finishRemaining(): Promise<void> {
    if (this.terminated || this.mapper.isClosed()) {
      return;
    }
    const rec = await this.input.lifecycle.get(this.input.harnessRunId);
    const events = this.mapper.finishForStatus(
      rec?.status,
      rec?.interruptId === undefined ? {} : { interruptId: rec.interruptId },
    );
    for (const event of events) {
      this.write(event);
    }
  }

  private handleError(error: unknown): void {
    if (isClientAbortError(error) && this.input.signal?.aborted === true) {
      this.input.log.debug({ runId: this.input.harnessRunId }, 'ag-ui stream aborted by client');
      return;
    }
    this.input.log.error(
      { err: error, runId: this.input.harnessRunId },
      'ag-ui event stream failed',
    );
    if (this.terminated || this.mapper.isClosed()) {
      return;
    }
    const message = error instanceof Error ? error.message : 'ag-ui event stream failed';
    for (const event of this.mapper.finishForStatus('failed', { message })) {
      this.write(event);
    }
  }
}

export function streamImmediateAgUi(events: readonly AgUiEvent[]): Response {
  const body = events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('');
  return new Response(body, { headers: SSE_HEADERS });
}

export function streamAgUiSse(input: AgUiSseInput): Response {
  let session: AgUiStream | undefined;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      session = new AgUiStream(input, controller);
      session.open();
    },
    cancel() {
      session?.terminate(true);
    },
  });
  return new Response(stream, { headers: SSE_HEADERS });
}
