import { describe, expect, test } from 'bun:test';
import type { SessionEvent } from '@harnesys/studio-shared';
import {
  HISTORY_EVENTS_BUDGET,
  type SessionStoreState,
  type ThreadHistoryWindow,
} from './session-types';
import { historyEventCount, trimHistoryCache } from './thread-log';

function emptyState(): SessionStoreState {
  return {
    events: {},
    feeds: {},
    viewedSeq: {},
    seenAt: {},
    seqCeil: {},
    activeRuns: {},
    contentEpoch: {},
    sentSkills: {},
    history: {},
    touchedAt: {},
    mountedThreads: [],
    focusedThreadId: null,
  };
}

function makeWindow(count: number): ThreadHistoryWindow {
  return {
    minThreadSeq: 1,
    maxThreadSeq: count,
    windowVersion: 1,
    hasMoreBefore: false,
    hasMoreAfter: false,
    hiddenRunsBefore: null,
    firstUserThreadSeq: 1,
  };
}

function makeEvents(count: number): SessionEvent[] {
  const out: SessionEvent[] = [];
  for (let i = 1; i <= count; i += 1) {
    out.push({ type: 'user', text: `msg-${i}`, threadSeq: i });
  }
  return out;
}

describe('trimHistoryCache', () => {
  test('evicts multiple oldest unprotected threads in one pass until within budget', () => {
    const perThread = Math.ceil(HISTORY_EVENTS_BUDGET * 0.4);
    const state = emptyState();
    const threads = [
      { id: 't-oldest', at: 10 },
      { id: 't-second', at: 20 },
      { id: 't-protected', at: 30 },
      { id: 't-newest', at: 40 },
    ];
    for (const entry of threads) {
      state.events[entry.id] = makeEvents(perThread);
      state.history[entry.id] = makeWindow(perThread);
      state.touchedAt[entry.id] = entry.at;
    }

    expect(historyEventCount(state)).toBeGreaterThan(HISTORY_EVENTS_BUDGET);

    const result = trimHistoryCache(state, ['t-protected']);
    expect(result.evicted).toBe('t-oldest');
    expect(result.evictedIds).toEqual(['t-oldest', 't-second']);
    expect(historyEventCount(result.state)).toBeLessThanOrEqual(HISTORY_EVENTS_BUDGET);
    expect(result.state.history['t-oldest']).toBeUndefined();
    expect(result.state.history['t-second']).toBeUndefined();
    expect(result.state.history['t-protected']).toBeDefined();
    expect(result.state.history['t-newest']).toBeDefined();
  });

  test('does nothing when total events are already within budget', () => {
    const state = emptyState();
    state.events['t-1'] = makeEvents(5);
    state.history['t-1'] = makeWindow(5);
    state.touchedAt['t-1'] = 10;

    const result = trimHistoryCache(state, []);
    expect(result.state).toBe(state);
    expect(result.evicted).toBeUndefined();
    expect(result.evictedIds).toEqual([]);
  });
});
