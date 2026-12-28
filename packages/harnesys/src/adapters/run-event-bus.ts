import type { SessionEvent } from '../ports/session.ts';

export type RunEventPublishListener = (
  threadId: string,
  runId: string,
  events: SessionEvent[],
) => void;

export interface RunEventBusOptions {
  onPublish?: RunEventPublishListener;
  maxQueueSize?: number;
}

export interface RunEventBus {
  publish(threadId: string, runId: string, events: SessionEvent[]): void;
  subscribe(runId: string): AsyncIterable<SessionEvent>;
}

const COMPACT_MIN_INDEX = 64;
const DEFAULT_MAX_QUEUE_SIZE = 10_000;

interface BusSubscriber {
  queue: Array<SessionEvent | undefined>;
  index: number;
  wake: (() => void) | null;
}

function compactSubscriberQueue(sub: BusSubscriber): void {
  if (sub.index === sub.queue.length) {
    sub.queue.length = 0;
    sub.index = 0;
    return;
  }
  if (sub.index >= COMPACT_MIN_INDEX && sub.index * 2 >= sub.queue.length) {
    sub.queue = sub.queue.slice(sub.index);
    sub.index = 0;
  }
}

function shiftSubscriberEvent(sub: BusSubscriber): SessionEvent | undefined {
  while (sub.index < sub.queue.length) {
    const event = sub.queue[sub.index];
    sub.queue[sub.index] = undefined;
    sub.index += 1;
    compactSubscriberQueue(sub);
    if (event !== undefined) {
      return event;
    }
  }
  return undefined;
}

export function createRunEventBus(options?: RunEventBusOptions): RunEventBus {
  const maxQueueSize = Math.max(1, options?.maxQueueSize ?? DEFAULT_MAX_QUEUE_SIZE);
  const subscribers = new Map<string, Set<BusSubscriber>>();
  return {
    publish(threadId: string, runId: string, events: SessionEvent[]): void {
      try {
        options?.onPublish?.(threadId, runId, events);
      } catch {
        // live fan-out must not break the run that published the event
      }
      if (events.length === 0) {
        return;
      }
      for (const sub of subscribers.get(runId) ?? []) {
        sub.queue.push(...events);
        const unread = sub.queue.length - sub.index;
        if (unread > maxQueueSize) {
          sub.queue = sub.queue.slice(sub.queue.length - maxQueueSize);
          sub.index = 0;
        } else {
          compactSubscriberQueue(sub);
        }
        sub.wake?.();
        sub.wake = null;
      }
    },
    subscribe(runId: string): AsyncIterable<SessionEvent> {
      const live = subscribers.get(runId) ?? new Set<BusSubscriber>();
      subscribers.set(runId, live);
      const self: BusSubscriber = { queue: [], index: 0, wake: null };
      live.add(self);
      let finished = false;
      const iterator: AsyncIterator<SessionEvent> = {
        next: async () => {
          for (;;) {
            const event = shiftSubscriberEvent(self);
            if (event !== undefined) {
              return { value: event, done: false };
            }
            if (finished) {
              return { value: undefined, done: true };
            }
            await new Promise<void>((resolve) => {
              self.wake = resolve;
            });
          }
        },
        return: async () => {
          finished = true;
          self.queue.length = 0;
          self.index = 0;
          live.delete(self);
          if (live.size === 0) {
            subscribers.delete(runId);
          }
          self.wake?.();
          self.wake = null;
          return { value: undefined, done: true };
        },
      };
      return {
        [Symbol.asyncIterator]() {
          return iterator;
        },
      };
    },
  };
}
