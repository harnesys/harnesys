import type { SessionEvent } from '../ports/session.ts';

export type RunEventPublishListener = (
  threadId: string,
  runId: string,
  events: SessionEvent[],
) => void;

export interface RunEventBusOptions {
  onPublish?: RunEventPublishListener;
}

export interface RunEventBus {
  publish(threadId: string, runId: string, events: SessionEvent[]): void;
  subscribe(runId: string): AsyncIterable<SessionEvent>;
}
interface BusSubscriber {
  queue: SessionEvent[];
  wake: (() => void) | null;
}
export function createRunEventBus(options?: RunEventBusOptions): RunEventBus {
  const subscribers = new Map<string, Set<BusSubscriber>>();
  return {
    publish(threadId: string, runId: string, events: SessionEvent[]): void {
      try {
        options?.onPublish?.(threadId, runId, events);
      } catch {
        // live fan-out must not break the run that published the event
      }
      for (const sub of subscribers.get(runId) ?? []) {
        sub.queue.push(...events);
        sub.wake?.();
        sub.wake = null;
      }
    },
    subscribe(runId: string): AsyncIterable<SessionEvent> {
      const live = subscribers.get(runId) ?? new Set<BusSubscriber>();
      subscribers.set(runId, live);
      const self: BusSubscriber = { queue: [], wake: null };
      live.add(self);
      let index = 0;
      let finished = false;
      const iterator: AsyncIterator<SessionEvent> = {
        next: async () => {
          for (;;) {
            const event = self.queue[index];
            if (event !== undefined) {
              index += 1;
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
          live.delete(self);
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
