import { Injectable } from '@harnesys/brix';
import {
  type EvalChangeHubSubscription,
  type EvalChangeListener,
  EvalEventHubPort,
  type EvalEventHubSubscription,
  type EvalFrameListener,
} from '../../domain/eval/eval-event-hub.port.ts';
import type { EvalBenchChange, EvalEventFrame } from '../../domain/eval/eval-events.ts';
import { EVAL_HUB_MAX_BYTES, EVAL_HUB_MAX_FRAMES } from '../../domain/eval/eval-policy.ts';
import { EventsWatchHubPort } from '../../domain/events-watch/events-watch-hub.port.ts';

interface EvalHubBenchState {
  subscribers: Set<EvalHubSubscriber>;
  changeSubscribers: Set<EvalChangeHubSubscriber>;
}

class EvalHubSubscriber implements EvalEventHubSubscription {
  private queue: EvalEventFrame[] = [];
  private bytes = 0;
  private overflowedFlag = false;
  private closedFlag = false;

  constructor(private readonly onPush: () => void) {}

  push(frame: EvalEventFrame, frameBytes: number): void {
    if (this.closedFlag || this.overflowedFlag) {
      return;
    }
    if (this.queue.length >= EVAL_HUB_MAX_FRAMES || this.bytes + frameBytes > EVAL_HUB_MAX_BYTES) {
      this.overflowedFlag = true;
      this.queue = [];
      this.bytes = 0;
      this.onPush();
      return;
    }
    this.queue.push(frame);
    this.bytes += frameBytes;
    this.onPush();
  }

  drain(): EvalEventFrame[] {
    if (this.queue.length === 0) {
      return [];
    }
    const frames = this.queue;
    this.queue = [];
    this.bytes = 0;
    return frames;
  }

  overflowed(): boolean {
    const value = this.overflowedFlag;
    this.overflowedFlag = false;
    return value;
  }

  closed(): boolean {
    return this.closedFlag;
  }

  close(): void {
    if (this.closedFlag) {
      return;
    }
    this.closedFlag = true;
    this.queue = [];
    this.bytes = 0;
    this.onPush();
  }
}

class EvalChangeHubSubscriber implements EvalChangeHubSubscription {
  private queue: EvalBenchChange[] = [];
  private closedFlag = false;

  constructor(private readonly onPush: () => void) {}

  push(change: EvalBenchChange): void {
    if (this.closedFlag) {
      return;
    }
    if (this.queue.length >= EVAL_HUB_MAX_FRAMES) {
      this.queue.shift();
    }
    this.queue.push(change);
    this.onPush();
  }

  drain(): EvalBenchChange[] {
    if (this.queue.length === 0) {
      return [];
    }
    const changes = this.queue;
    this.queue = [];
    return changes;
  }

  closed(): boolean {
    return this.closedFlag;
  }

  close(): void {
    if (this.closedFlag) {
      return;
    }
    this.closedFlag = true;
    this.queue = [];
    this.onPush();
  }
}

@Injectable()
export class EvalEventHub extends EvalEventHubPort {
  private readonly benches = new Map<string, EvalHubBenchState>();
  private readonly frameListeners = new Set<EvalFrameListener>();
  private readonly changeListeners = new Set<EvalChangeListener>();
  private closedAll = false;

  constructor(private readonly watchHub?: EventsWatchHubPort) {
    super();
  }

  publish(orgId: string, benchId: string, frame: EvalEventFrame): void {
    for (const listener of [...this.frameListeners]) {
      try {
        listener(orgId, benchId, frame);
      } catch {
        // global listeners must not break eval event fan-out
      }
    }
    const key = benchKey(orgId, benchId);
    const state = this.benches.get(key);
    if (state === undefined || state.subscribers.size === 0) {
      return;
    }
    const frameBytes = Buffer.byteLength(JSON.stringify(frame), 'utf8');
    for (const subscriber of state.subscribers) {
      subscriber.push(frame, frameBytes);
    }
  }

  publishChange(orgId: string, benchId: string, change: EvalBenchChange): void {
    try {
      this.watchHub?.publish(orgId, 'evals.changed', { orgId, ...change });
    } catch {
      // watch-hub publish failures never fail eval state transitions
    }
    for (const listener of [...this.changeListeners]) {
      try {
        listener(orgId, benchId, change);
      } catch {
        // global listeners must not break eval change fan-out
      }
    }
    const state = this.benches.get(benchKey(orgId, benchId));
    if (state === undefined || state.changeSubscribers.size === 0) {
      return;
    }
    for (const subscriber of state.changeSubscribers) {
      subscriber.push(change);
    }
  }

  override subscribeAllFrames(listener: EvalFrameListener): () => void {
    this.frameListeners.add(listener);
    return () => {
      this.frameListeners.delete(listener);
    };
  }

  override subscribeAllChanges(listener: EvalChangeListener): () => void {
    this.changeListeners.add(listener);
    return () => {
      this.changeListeners.delete(listener);
    };
  }

  subscribe(orgId: string, benchId: string, onPush: () => void): EvalEventHubSubscription {
    const state = this.stateOf(orgId, benchId);
    const subscriber = new EvalHubSubscriber(onPush);
    state.subscribers.add(subscriber);
    if (this.closedAll) {
      subscriber.close();
    }
    return {
      drain: () => subscriber.drain(),
      overflowed: () => subscriber.overflowed(),
      closed: () => subscriber.closed(),
      close: () => {
        subscriber.close();
        state.subscribers.delete(subscriber);
        this.pruneState(orgId, benchId, state);
      },
    };
  }

  subscribeChanges(orgId: string, benchId: string, onPush: () => void): EvalChangeHubSubscription {
    const state = this.stateOf(orgId, benchId);
    const subscriber = new EvalChangeHubSubscriber(onPush);
    state.changeSubscribers.add(subscriber);
    if (this.closedAll) {
      subscriber.close();
    }
    return {
      drain: () => subscriber.drain(),
      closed: () => subscriber.closed(),
      close: () => {
        subscriber.close();
        state.changeSubscribers.delete(subscriber);
        this.pruneState(orgId, benchId, state);
      },
    };
  }

  closeAll(): void {
    this.closedAll = true;
    for (const state of this.benches.values()) {
      for (const subscriber of state.subscribers) {
        subscriber.close();
      }
      for (const subscriber of state.changeSubscribers) {
        subscriber.close();
      }
    }
    this.benches.clear();
  }

  onModuleDestroy(): void {
    this.closeAll();
  }

  private stateOf(orgId: string, benchId: string): EvalHubBenchState {
    const key = benchKey(orgId, benchId);
    let state = this.benches.get(key);
    if (state === undefined) {
      state = { subscribers: new Set(), changeSubscribers: new Set() };
      this.benches.set(key, state);
    }
    return state;
  }

  private pruneState(orgId: string, benchId: string, state: EvalHubBenchState): void {
    if (state.subscribers.size > 0 || state.changeSubscribers.size > 0) {
      return;
    }
    const key = benchKey(orgId, benchId);
    if (this.benches.get(key) === state) {
      this.benches.delete(key);
    }
  }
}

function benchKey(orgId: string, benchId: string): string {
  return `${orgId}:${benchId}`;
}
