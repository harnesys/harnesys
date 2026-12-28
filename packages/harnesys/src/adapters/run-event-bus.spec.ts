import { describe, expect, test } from 'bun:test';
import type { SessionEvent } from '../ports/session.ts';
import { createRunEventBus } from './run-event-bus.ts';

function delta(seq: number): SessionEvent {
  return { type: 'text-delta', text: `chunk-${seq}`, seq, runId: 'run-1' } as SessionEvent;
}

describe('createRunEventBus', () => {
  test('compacts consumed queue entries across high event volume', async () => {
    const bus = createRunEventBus();
    const it = bus.subscribe('run-1')[Symbol.asyncIterator]();
    const batch = Array.from({ length: 200 }, (_, i) => delta(i + 1));
    bus.publish('thread-1', 'run-1', batch);

    const received: number[] = [];
    for (let i = 0; i < 150; i += 1) {
      const next = await it.next();
      expect(next.done).toBe(false);
      received.push(next.value.seq ?? 0);
    }
    expect(received[0]).toBe(1);
    expect(received[149]).toBe(150);

    bus.publish('thread-1', 'run-1', [delta(201), delta(202)]);
    for (let seq = 151; seq <= 202; seq += 1) {
      const next = await it.next();
      expect(next.done).toBe(false);
      expect(next.value.seq).toBe(seq);
    }
    await it.return?.(undefined);
  });

  test('enforces bounded maxQueueSize by keeping the latest events for stalled subscribers', async () => {
    const bus = createRunEventBus({ maxQueueSize: 4 });
    const it = bus.subscribe('run-1')[Symbol.asyncIterator]();
    bus.publish(
      'thread-1',
      'run-1',
      Array.from({ length: 10 }, (_, i) => delta(i + 1)),
    );

    const received: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      const next = await it.next();
      expect(next.done).toBe(false);
      received.push(next.value.seq ?? 0);
    }
    expect(received).toEqual([7, 8, 9, 10]);
    await it.return?.(undefined);
  });

  test('removes subscriber sets on return and allows clean resubscription', async () => {
    const bus = createRunEventBus();
    const first = bus.subscribe('run-ephemeral')[Symbol.asyncIterator]();
    const second = bus.subscribe('run-ephemeral')[Symbol.asyncIterator]();

    await first.return?.(undefined);
    bus.publish('thread-1', 'run-ephemeral', [delta(1)]);
    expect((await second.next()).value.seq).toBe(1);
    expect((await first.next()).done).toBe(true);

    await second.return?.(undefined);
    // Publishing after the last subscriber leaves is a no-op and does not leak into future subscribers.
    bus.publish('thread-1', 'run-ephemeral', [delta(2)]);

    const third = bus.subscribe('run-ephemeral')[Symbol.asyncIterator]();
    bus.publish('thread-1', 'run-ephemeral', [delta(3)]);
    expect((await third.next()).value.seq).toBe(3);
    await third.return?.(undefined);
  });
});
