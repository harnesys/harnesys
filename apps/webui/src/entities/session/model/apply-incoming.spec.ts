import { describe, expect, test } from 'bun:test';
import type { SessionEvent } from '@harnesys/studio-shared';
import { applyIncomingEvents } from './apply-incoming';
import type { FeedDecision } from './feed/feed-types';

function delta(seq: number, text: string): SessionEvent {
  return { type: 'text-delta', runId: 'r1', seq, id: 'slot-1', text };
}

function empty() {
  return { events: [] as SessionEvent[], seenAt: {}, seqCeil: {} };
}

describe('snapshot replay during a live run', () => {
  test('a snapshot of deltas already delivered adds nothing', () => {
    const live = applyIncomingEvents(empty(), [delta(1, 'Te'), delta(2, 'st')], 1);
    expect(live.events).toHaveLength(1);
    expect(live.events[0]?.type === 'text-delta' && live.events[0].text).toBe('Test');

    const replay = applyIncomingEvents(live, [delta(1, 'Te'), delta(2, 'st')], 2);
    expect(replay.accepted).toBe(0);
    expect(replay.events).toBe(live.events);
    expect(replay.events).toHaveLength(1);
  });

  test('a snapshot starting at zero appends every delta once and coalesces the slot', () => {
    const replay = applyIncomingEvents(
      empty(),
      [delta(1, 'Отчёт '), delta(2, 'по шагу '), delta(3, '1')],
      1,
    );
    expect(replay.events).toHaveLength(1);
    const [event] = replay.events;
    expect(event?.type === 'text-delta' && event.text).toBe('Отчёт по шагу 1');
    expect(replay.seqCeil).toEqual({ r1: 3 });
  });

  test('a snapshot behind the client tail leaves the live text untouched', () => {
    const live = applyIncomingEvents(
      empty(),
      [delta(1, 'Отчёт '), delta(2, 'по шагу '), delta(3, '2/10')],
      1,
    );
    const stale = applyIncomingEvents(live, [delta(1, 'Отчёт '), delta(2, 'по шагу ')], 2);
    expect(stale.accepted).toBe(0);
    expect(stale.events).toBe(live.events);
    const [event] = stale.events;
    expect(event?.type === 'text-delta' && event.text).toBe('Отчёт по шагу 2/10');
  });

  test('a snapshot ahead of the client appends only the missing tail', () => {
    const live = applyIncomingEvents(empty(), [delta(1, 'Отчёт ')], 1);
    const healed = applyIncomingEvents(
      live,
      [delta(1, 'Отчёт '), delta(2, 'по шагу '), delta(3, '3/10')],
      2,
    );
    expect(healed.accepted).toBe(2);
    expect(healed.events).toHaveLength(1);
    const [event] = healed.events;
    expect(event?.type === 'text-delta' && event.text).toBe('Отчёт по шагу 3/10');
  });
});

describe('dedupe fast path', () => {
  test('a server echo of an optimistic row merges in place', () => {
    const optimistic: SessionEvent = { type: 'user', text: 'hi', clientEventId: 'ce-1' };
    const log = applyIncomingEvents(empty(), [optimistic], 1);
    const echo: SessionEvent = {
      type: 'user',
      text: 'hi',
      clientEventId: 'ce-1',
      runId: 'r1',
      seq: 3,
    };
    const sink: FeedDecision[] = [];
    const next = applyIncomingEvents(log, [echo], 2, sink);

    expect(next.events).toHaveLength(1);
    expect(next.events[0]).toEqual(echo);
    expect(sink[0]).toMatchObject({ merged: true, replaces: true, index: 0 });
  });

  test('a run frame without clientEventId merges into the row by threadSeq', () => {
    const threadFrame: SessionEvent = {
      type: 'user',
      text: 'hi',
      clientEventId: 'ce-1',
      threadSeq: 42,
    };
    const log = applyIncomingEvents(empty(), [threadFrame], 1);
    const runFrame: SessionEvent = { type: 'user', text: 'hi', runId: 'r1', seq: 1, threadSeq: 42 };
    const next = applyIncomingEvents(log, [runFrame], 2);

    expect(next.events).toHaveLength(1);
    expect(next.events[0]).toMatchObject({ clientEventId: 'ce-1', runId: 'r1', threadSeq: 42 });
  });

  test('a later echo of a merged row still matches by clientEventId', () => {
    const threadFrame: SessionEvent = {
      type: 'user',
      text: 'hi',
      clientEventId: 'ce-1',
      threadSeq: 42,
    };
    let log = applyIncomingEvents(empty(), [threadFrame], 1);
    log = applyIncomingEvents(
      log,
      [{ type: 'user', text: 'hi', runId: 'r1', seq: 1, threadSeq: 42 }],
      2,
    );
    const echo: SessionEvent = {
      type: 'user',
      text: 'hi',
      clientEventId: 'ce-1',
      threadSeq: 42,
    };
    const next = applyIncomingEvents(log, [echo], 3);

    expect(next.events).toHaveLength(1);
    expect(next.events[0]).toMatchObject({ clientEventId: 'ce-1', runId: 'r1', seq: 1 });
  });

  test('a known runId:seq row is dropped by the ceiling, not by the scan', () => {
    const call: SessionEvent = {
      type: 'tool',
      phase: 'requested',
      toolCallId: 'c1',
      name: 'Read',
      runId: 'r1',
      seq: 1,
    };
    const log = applyIncomingEvents(empty(), [call], 1);
    const replay = applyIncomingEvents(log, [call], 2);

    expect(replay.accepted).toBe(0);
    expect(replay.events).toBe(log.events);
    expect(replay.events).toHaveLength(1);
  });

  test('rows without a stable key are appended as-is', () => {
    const notice: SessionEvent = { type: 'user', text: 'tick' };
    const log = applyIncomingEvents(empty(), [notice, notice], 1);

    expect(log.events).toHaveLength(2);
  });

  test('reusing an earlier snapshot does not corrupt its identity lookup', () => {
    const base = applyIncomingEvents(
      empty(),
      [{ type: 'user', text: 'first', clientEventId: 'ce-1', threadSeq: 1 }],
      1,
    );
    const branchA = applyIncomingEvents(
      base,
      [{ type: 'user', text: 'branch-a', clientEventId: 'ce-2', threadSeq: 2 }],
      2,
    );
    const branchB = applyIncomingEvents(
      base,
      [{ type: 'user', text: 'branch-b', clientEventId: 'ce-2', threadSeq: 3 }],
      3,
    );
    expect(branchA.events).toHaveLength(2);
    expect(branchB.events).toHaveLength(2);
    expect(branchB.events[1]).toMatchObject({ text: 'branch-b', threadSeq: 3 });
  });

  test('stream push followed by deduped non-stream echo keeps indices accurate', () => {
    let log = applyIncomingEvents(
      empty(),
      [{ type: 'user', text: 'prompt', clientEventId: 'ce-1' }],
      1,
    );
    log = applyIncomingEvents(log, [delta(1, 'hello '), delta(2, 'world')], 2);
    log = applyIncomingEvents(
      log,
      [{ type: 'user', text: 'prompt', clientEventId: 'ce-1', threadSeq: 10 }],
      3,
    );
    expect(log.events).toHaveLength(2);
    expect(log.events[0]).toMatchObject({ clientEventId: 'ce-1', threadSeq: 10 });
    expect(log.events[1]).toMatchObject({ type: 'text-delta', text: 'hello world' });
  });
});
