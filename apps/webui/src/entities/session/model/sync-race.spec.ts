import { describe, expect, test } from 'bun:test';
import type { ThreadSummary, ThreadSyncResponse } from '@harnesys/contracts';
import type { SessionEvent } from '@harnesys/studio-shared';
import { feedDrop, feedUpdate } from './feed/feed-engine';
import { applyBatches } from './session-batches';
import type { SessionStoreState } from './session-types';
import { applySyncResponse } from './thread-log';

const THREAD = 'thread-sync-race';
const SUMMARY = { id: THREAD } as ThreadSummary;

function backgroundReport(threadSeq: number): SessionEvent {
  return {
    type: 'user',
    text: [
      '<event kind="background" source="Probe" code="spawn-1" status="finished" at="2026-12-21T20:33:47.000Z">',
      '<body>result</body>',
      '</event>',
    ].join('\n'),
    origin: 'background-agent',
    runId: 'run-wake',
    seq: 1,
    threadSeq,
    clientEventId: 'bg-report:spawn-1',
  } as SessionEvent;
}

function initialEvents(): SessionEvent[] {
  return [
    {
      type: 'user',
      text: 'start',
      runId: 'run-parent',
      seq: 1,
      threadSeq: 1,
      clientEventId: 'ce-start',
    } as SessionEvent,
    { type: 'run.started', attempt: 1, runId: 'run-parent', seq: 2, threadSeq: 2 } as SessionEvent,
  ];
}

function stateWith(events: SessionEvent[]): SessionStoreState {
  feedDrop([THREAD]);
  return {
    events: { [THREAD]: events },
    feeds: { [THREAD]: feedUpdate(THREAD, events, {}, null) },
    viewedSeq: {},
    seenAt: {},
    seqCeil: { [THREAD]: { 'run-parent': 2 } },
    activeRuns: {},
    contentEpoch: {},
    sentSkills: {},
    history: {
      [THREAD]: {
        minThreadSeq: 1,
        maxThreadSeq: 2,
        windowVersion: 1,
        hasMoreBefore: false,
        hasMoreAfter: false,
        hiddenRunsBefore: null,
        firstUserThreadSeq: 1,
      },
    },
    touchedAt: { [THREAD]: 1 },
    mountedThreads: [THREAD],
    focusedThreadId: THREAD,
  };
}

function backgroundCards(state: SessionStoreState): number {
  return (state.feeds[THREAD]?.runs ?? []).reduce(
    (count, run) =>
      count +
      run.segments.filter(
        (segment) => segment.kind === 'user' && segment.event.clientEventId === 'bg-report:spawn-1',
      ).length,
    0,
  );
}

describe('thread event sync races', () => {
  test('a live event that arrives while its sync response is in flight stays single', () => {
    let state = stateWith(initialEvents());
    const live = backgroundReport(3);
    state = applyBatches(state, new Map([[THREAD, [live]]]));
    expect(state.events[THREAD]?.map((event) => event.threadSeq)).toEqual([1, 2, 3]);
    expect(backgroundCards(state)).toBe(1);

    const response = {
      reset: false,
      summary: SUMMARY,
      events: [live],
      cursor: 3,
      hasMore: false,
      deletions: [],
    } as ThreadSyncResponse;
    // The request was sent from cursor 2, even though live delivery moved the
    // local window cursor to 3 before the response arrived.
    const applied = applySyncResponse(state, THREAD, response, 2);

    expect(applied.events[THREAD]?.map((event) => event.threadSeq)).toEqual([1, 2, 3]);
    expect(backgroundCards(applied)).toBe(1);
    expect(applied.history[THREAD]?.maxThreadSeq).toBe(3);
  });

  test('a live event newer than the response cursor is kept exactly once', () => {
    let state = stateWith(initialEvents());
    const live = backgroundReport(3);
    const newer = {
      type: 'run.started',
      attempt: 1,
      runId: 'run-wake',
      seq: 2,
      threadSeq: 4,
    } as SessionEvent;
    state = applyBatches(state, new Map([[THREAD, [live, newer]]]));
    const response = {
      reset: false,
      summary: SUMMARY,
      events: [live],
      cursor: 3,
      hasMore: true,
      deletions: [],
    } as ThreadSyncResponse;

    const applied = applySyncResponse(state, THREAD, response, 2);

    expect(applied.events[THREAD]?.map((event) => event.threadSeq)).toEqual([1, 2, 3, 4]);
    expect(backgroundCards(applied)).toBe(1);
  });
});
