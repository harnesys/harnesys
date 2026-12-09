import { describe, expect, test } from 'bun:test';
import type { ThreadHistoryPage, ThreadSummary, ThreadSyncResponse } from '@harnesys/contracts';
import type { SessionEvent } from '@harnesys/studio-shared';
import type { SessionStoreState, ThreadHistoryWindow } from './session-types';
import { applyHistoryPage, applySyncResponse } from './thread-log';

const SUMMARY = { id: 't1' } as ThreadSummary;

const WINDOW: ThreadHistoryWindow = {
  minThreadSeq: 10,
  maxThreadSeq: 30,
  syncedThrough: 30,
  windowVersion: 4,
  hasMoreBefore: true,
  hasMoreAfter: false,
  hiddenRunsBefore: 12,
  firstUserThreadSeq: 3,
};

function userEvent(threadSeq: number): SessionEvent {
  return { type: 'user', text: 'START', clientEventId: `ce-${threadSeq}`, threadSeq };
}

function stateWith(events: SessionEvent[]): SessionStoreState {
  return {
    events: { t1: events },
    feeds: {},
    viewedSeq: {},
    seenAt: {},
    seqCeil: { t1: { 'run-old': 7 } },
    activeRuns: {},
    contentEpoch: {},
    sentSkills: {},
    history: { t1: { ...WINDOW } },
    touchedAt: { t1: 1 },
    mountedThreads: [],
    focusedThreadId: null,
  };
}

function pageOf(overrides: Partial<ThreadHistoryPage>): ThreadHistoryPage {
  return {
    kind: 'before',
    summary: SUMMARY,
    events: [],
    minThreadSeq: 0,
    maxThreadSeq: 0,
    hasMoreBefore: false,
    hasMoreAfter: false,
    hiddenRunsBefore: null,
    firstUserThreadSeq: null,
    ...overrides,
  };
}

describe('applyHistoryPage', () => {
  test('an empty before page only clears hasMoreBefore and keeps the bounds', () => {
    const state = stateWith([userEvent(10), userEvent(20), userEvent(30)]);
    const next = applyHistoryPage(state, 't1', pageOf({ kind: 'before', events: [] }));
    expect(next.history.t1?.hasMoreBefore).toBe(false);
    expect(next.history.t1?.minThreadSeq).toBe(WINDOW.minThreadSeq);
    expect(next.history.t1?.maxThreadSeq).toBe(WINDOW.maxThreadSeq);
    expect(next.history.t1?.windowVersion).toBe(WINDOW.windowVersion);
    expect(next.history.t1?.firstUserThreadSeq).toBe(WINDOW.firstUserThreadSeq);
    expect(next.events.t1).toBe(state.events.t1);
  });

  test('a before page prepends and keeps the cursor and seq ceilings', () => {
    const state = stateWith([userEvent(10), userEvent(20)]);
    const next = applyHistoryPage(
      state,
      't1',
      pageOf({
        kind: 'before',
        events: [userEvent(4), userEvent(6)],
        minThreadSeq: 4,
        maxThreadSeq: 6,
        hasMoreBefore: false,
        hiddenRunsBefore: 0,
      }),
    );
    expect(next.events.t1?.map((event) => event.threadSeq)).toEqual([4, 6, 10, 20]);
    expect(next.history.t1?.minThreadSeq).toBe(4);
    expect(next.history.t1?.maxThreadSeq).toBe(WINDOW.maxThreadSeq);
    expect(next.history.t1?.windowVersion).toBe(WINDOW.windowVersion);
    expect(next.history.t1?.hiddenRunsBefore).toBe(0);
    expect(next.seqCeil.t1).toEqual({ 'run-old': 7 });
  });

  test('a range page replaces the requested interval and never resets seq ceilings', () => {
    const state = stateWith([userEvent(10), userEvent(20), userEvent(30)]);
    const next = applyHistoryPage(
      state,
      't1',
      pageOf({
        kind: 'range',
        events: [userEvent(12), userEvent(22)],
        minThreadSeq: 12,
        maxThreadSeq: 22,
      }),
      { rangeFrom: 10, rangeTo: 30 },
    );
    expect(next.events.t1?.map((event) => event.threadSeq)).toEqual([12, 22]);
    expect(next.history.t1?.maxThreadSeq).toBe(WINDOW.maxThreadSeq);
    expect(next.history.t1?.windowVersion).toBe(WINDOW.windowVersion);
    expect(next.history.t1?.hasMoreBefore).toBe(WINDOW.hasMoreBefore);
    expect(next.seqCeil.t1).toEqual({ 'run-old': 7 });
  });
});

describe('applySyncResponse loose events', () => {
  test('an event inserted behind the live tail still lands when the sync starts at the synced cursor', () => {
    const state = stateWith([userEvent(121), userEvent(123)]);
    state.history.t1 = {
      ...WINDOW,
      minThreadSeq: 110,
      maxThreadSeq: 123,
      syncedThrough: 121,
    };
    const response = {
      summary: SUMMARY,
      events: [userEvent(122)],
      cursor: 122,
      hasMore: false,
      deletions: [],
      reset: false,
    } as ThreadSyncResponse;
    const next = applySyncResponse(state, 't1', response, state.history.t1.syncedThrough);
    expect(next.events.t1?.map((event) => event.threadSeq)).toEqual([121, 122, 123]);
    expect(next.history.t1?.syncedThrough).toBe(122);
    expect(next.history.t1?.maxThreadSeq).toBe(123);
  });
});
