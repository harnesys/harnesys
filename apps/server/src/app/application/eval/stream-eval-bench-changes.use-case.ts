import { Injectable } from '@harnesys/brix';
import type { EvalBenchChange } from '@harnesys/contracts';
import { EvalBenchNotFound } from '../../domain/eval/eval.error.ts';
import type { EvalChangeHubSubscription } from '../../domain/eval/eval-event-hub.port.ts';
import { EvalEventHubPort } from '../../domain/eval/eval-event-hub.port.ts';
import { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';

export interface StreamEvalBenchChangesRequest {
  orgId: string;
  benchId: string;
  signal: AbortSignal;
}

interface ChangeWake {
  pending: boolean;
  resume: (() => void) | null;
}

@Injectable()
export class StreamEvalBenchChangesUseCase {
  constructor(
    private readonly repository: EvalRepositoryPort,
    private readonly hub: EvalEventHubPort,
  ) {}

  async execute(request: StreamEvalBenchChangesRequest): Promise<AsyncIterable<EvalBenchChange>> {
    const aggregate = await this.repository.getBenchAggregate(request.orgId, request.benchId);
    if (aggregate === null) {
      throw new EvalBenchNotFound(request.benchId);
    }
    return this.stream(request.orgId, request.benchId, request.signal);
  }

  private async *stream(
    orgId: string,
    benchId: string,
    signal: AbortSignal,
  ): AsyncGenerator<EvalBenchChange> {
    if (signal.aborted) {
      return;
    }
    const wake: ChangeWake = { pending: false, resume: null };
    const onPush = (): void => {
      wake.pending = true;
      const resume = wake.resume;
      wake.resume = null;
      resume?.();
    };
    const subscription = this.hub.subscribeChanges(orgId, benchId, onPush);
    try {
      yield* this.drainChanges(signal, subscription, wake);
    } finally {
      subscription.close();
    }
  }

  private async *drainChanges(
    signal: AbortSignal,
    subscription: EvalChangeHubSubscription,
    wake: ChangeWake,
  ): AsyncGenerator<EvalBenchChange> {
    for (;;) {
      if (signal.aborted || subscription.closed()) {
        return;
      }
      const changes = subscription.drain();
      if (changes.length === 0) {
        if (wake.pending) {
          wake.pending = false;
          continue;
        }
        await waitForPush(signal, subscription, wake);
        continue;
      }
      wake.pending = false;
      for (const change of changes) {
        if (signal.aborted) {
          return;
        }
        yield change;
      }
    }
  }
}

function waitForPush(
  signal: AbortSignal,
  subscription: EvalChangeHubSubscription,
  wake: ChangeWake,
): Promise<void> {
  return new Promise<void>((resolve) => {
    if (signal.aborted || subscription.closed()) {
      resolve();
      return;
    }
    const done = (): void => {
      signal.removeEventListener('abort', done);
      if (wake.resume === done) {
        wake.resume = null;
      }
      resolve();
    };
    wake.resume = done;
    signal.addEventListener('abort', done, { once: true });
  });
}
