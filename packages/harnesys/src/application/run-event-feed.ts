import type { RunEventBus } from '../adapters/run-event-bus.ts';
import { IDLE_BACKSTOP_MS } from '../constants.ts';
import type { RunEventStore } from '../ports/run-event-store.ts';
import type { RunLifecycleStore } from '../ports/run-lifecycle-store.ts';
import type { SessionEvent } from '../ports/session.ts';
export interface RunEventFeed {
  subscribe(runId: string, fromSeq: number): AsyncIterable<SessionEvent>;
  publish(threadId: string, runId: string, events: SessionEvent[]): void;
}
function seqOf(event: SessionEvent): number {
  return (
    (
      event as {
        seq?: number;
      }
    ).seq ?? 0
  );
}
function isBoundary(event: SessionEvent): boolean {
  return (
    event.type === 'ask' ||
    event.type === 'done' ||
    event.type === 'error' ||
    event.type === 'run.completed' ||
    event.type === 'run.failed' ||
    event.type === 'run.cancelled'
  );
}
function isClosedStatus(status: string): boolean {
  return (
    status !== 'running' && status !== 'queued' && status !== 'waiting' && status !== 'needs_input'
  );
}
export interface RunEventFeedDeps {
  events: Pick<RunEventStore, 'tail'>;
  lifecycle: Pick<RunLifecycleStore, 'get'>;
  bus: RunEventBus;
  idleMs?: number;
}
export function createRunEventFeed(deps: RunEventFeedDeps): RunEventFeed {
  const idleMs = deps.idleMs ?? IDLE_BACKSTOP_MS;
  return {
    publish(threadId, runId, events) {
      deps.bus.publish(threadId, runId, events);
    },
    async *subscribe(runId, fromSeq) {
      const live = deps.bus.subscribe(runId);
      const it = live[Symbol.asyncIterator]();
      const pending: Array<{ event: SessionEvent; beforeReplay: boolean }> = [];
      let replayDone = false;
      let closed = false;
      const signal: { wake: (() => void) | null } = { wake: null };
      const pump = (async () => {
        try {
          for (;;) {
            const next = await it.next();
            if (next.done) {
              break;
            }
            pending.push({ event: next.value, beforeReplay: !replayDone });
            signal.wake?.();
            signal.wake = null;
          }
        } finally {
          closed = true;
          signal.wake?.();
          signal.wake = null;
        }
      })();
      const take = async (): Promise<SessionEvent | null> => {
        while (pending.length === 0 && !closed) {
          await new Promise<void>((resolve) => {
            signal.wake = resolve;
          });
        }
        return pending.shift()?.event ?? null;
      };
      try {
        const missed = await deps.events.tail(runId, fromSeq);
        replayDone = true;
        let lastSeq = fromSeq;
        for (const ev of missed) {
          lastSeq = Math.max(lastSeq, seqOf(ev));
          yield ev;
        }
        let boundary = false;
        while (pending.length > 0) {
          const item = pending.shift();
          if (item === undefined) {
            break;
          }
          if (item.beforeReplay && item.event.seq === undefined) {
            continue;
          }
          const seq = item.event.seq;
          if (seq !== undefined) {
            if (seq <= lastSeq) {
              continue;
            }
            lastSeq = seq;
          }
          if (isBoundary(item.event)) {
            boundary = true;
          }
          yield item.event;
        }
        if (boundary) {
          const rec = await deps.lifecycle.get(runId);
          if (rec && isClosedStatus(rec.status)) {
            return;
          }
        }
        let inflight: Promise<SessionEvent | null> | undefined;
        while (true) {
          if (inflight === undefined) {
            inflight = take();
          }
          let timer: ReturnType<typeof setTimeout> | undefined;
          let next: SessionEvent | null;
          try {
            next = await Promise.race([
              inflight,
              new Promise<null>((resolve) => {
                timer = setTimeout(() => resolve(null), idleMs);
              }),
            ]);
          } finally {
            if (timer !== undefined) {
              clearTimeout(timer);
            }
          }
          if (next === null) {
            if (closed) {
              return;
            }
            const rec = await deps.lifecycle.get(runId);
            if (rec === null || isClosedStatus(rec.status)) {
              return;
            }
            continue;
          }
          inflight = undefined;
          const seq = next.seq;
          if (seq !== undefined && seq <= lastSeq) {
            continue;
          }
          if (seq !== undefined) {
            lastSeq = seq;
          }
          if (isBoundary(next)) {
            const rec = await deps.lifecycle.get(runId);
            yield next;
            if (rec && isClosedStatus(rec.status)) {
              return;
            }
            continue;
          }
          yield next;
        }
      } finally {
        replayDone = true;
        await it.return?.(undefined);
        await pump.catch(() => {});
      }
    },
  };
}
