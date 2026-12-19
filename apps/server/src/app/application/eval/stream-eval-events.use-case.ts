import { Injectable } from '@harnesys/brix';
import type { EvalEventFrame } from '@harnesys/contracts';
import { EvalBenchNotFound } from '../../domain/eval/eval.error.ts';
import type { EvalEventHubSubscription } from '../../domain/eval/eval-event-hub.port.ts';
import { EvalEventHubPort } from '../../domain/eval/eval-event-hub.port.ts';
import { EVAL_EVENT_REPLAY_PAGE } from '../../domain/eval/eval-policy.ts';
import { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';

export interface StreamEvalEventsRequest {
  orgId: string;
  benchId: string;
  fromSeq: number;
  signal: AbortSignal;
}

interface ReplayCursor {
  value: number;
}

interface PushWake {
  pending: boolean;
  resume: (() => void) | null;
}

interface StreamContext {
  orgId: string;
  benchId: string;
  signal: AbortSignal;
  cursor: ReplayCursor;
  wake: PushWake;
}

@Injectable()
export class StreamEvalEventsUseCase {
  constructor(
    private readonly repository: EvalRepositoryPort,
    private readonly hub: EvalEventHubPort,
  ) {}

  async execute(request: StreamEvalEventsRequest): Promise<AsyncIterable<EvalEventFrame>> {
    const aggregate = await this.repository.getBenchAggregate(request.orgId, request.benchId);
    if (aggregate === null) {
      throw new EvalBenchNotFound(request.benchId);
    }
    const fromSeq =
      Number.isSafeInteger(request.fromSeq) && request.fromSeq >= 0 ? request.fromSeq : 0;
    const cursor = fromSeq > aggregate.lastEventSeq ? 0 : fromSeq;
    return this.stream(request.orgId, request.benchId, cursor, request.signal);
  }

  private async *stream(
    orgId: string,
    benchId: string,
    fromSeq: number,
    signal: AbortSignal,
  ): AsyncGenerator<EvalEventFrame> {
    if (signal.aborted) {
      return;
    }
    const context: StreamContext = {
      orgId,
      benchId,
      signal,
      cursor: { value: fromSeq },
      wake: { pending: false, resume: null },
    };
    const onPush = (): void => {
      context.wake.pending = true;
      const resume = context.wake.resume;
      context.wake.resume = null;
      resume?.();
    };
    const subscription = this.hub.subscribe(orgId, benchId, onPush);
    try {
      yield* this.replay(context);
      yield* this.mergeLoop(context, subscription);
    } finally {
      subscription.close();
    }
  }

  private async *mergeLoop(
    context: StreamContext,
    subscription: EvalEventHubSubscription,
  ): AsyncGenerator<EvalEventFrame> {
    for (;;) {
      if (context.signal.aborted || subscription.closed()) {
        return;
      }
      if (subscription.overflowed()) {
        subscription.drain();
        yield* this.replay(context);
        continue;
      }
      const frames = subscription.drain();
      if (frames.length === 0) {
        if (context.wake.pending) {
          context.wake.pending = false;
          continue;
        }
        await this.waitForPush(context, subscription);
        continue;
      }
      context.wake.pending = false;
      yield* this.deliverFrames(context, frames);
    }
  }

  private async *deliverFrames(
    context: StreamContext,
    frames: EvalEventFrame[],
  ): AsyncGenerator<EvalEventFrame> {
    frames.sort((left, right) => left.seq - right.seq);
    for (const frame of frames) {
      if (context.signal.aborted) {
        return;
      }
      if (frame.seq <= context.cursor.value) {
        continue;
      }
      if (frame.seq > context.cursor.value + 1) {
        yield* this.replay(context);
      }
      if (frame.seq === context.cursor.value + 1) {
        context.cursor.value = frame.seq;
        yield frame;
      }
    }
  }

  private async *replay(context: StreamContext): AsyncGenerator<EvalEventFrame> {
    for (;;) {
      if (context.signal.aborted) {
        return;
      }
      const page = await this.repository.listEventsAfter(
        context.orgId,
        context.benchId,
        context.cursor.value,
        EVAL_EVENT_REPLAY_PAGE,
      );
      if (page.length === 0) {
        return;
      }
      for (const frame of page) {
        if (context.signal.aborted) {
          return;
        }
        if (frame.seq <= context.cursor.value) {
          continue;
        }
        context.cursor.value = frame.seq;
        yield frame;
      }
      if (page.length < EVAL_EVENT_REPLAY_PAGE) {
        return;
      }
    }
  }

  private waitForPush(
    context: StreamContext,
    subscription: EvalEventHubSubscription,
  ): Promise<void> {
    return new Promise<void>((resolve) => {
      if (context.signal.aborted || subscription.closed()) {
        resolve();
        return;
      }
      const done = (): void => {
        context.signal.removeEventListener('abort', done);
        if (context.wake.resume === done) {
          context.wake.resume = null;
        }
        resolve();
      };
      context.wake.resume = done;
      context.signal.addEventListener('abort', done, { once: true });
    });
  }
}
