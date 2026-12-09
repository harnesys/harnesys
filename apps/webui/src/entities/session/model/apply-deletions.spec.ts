import { describe, expect, test } from 'bun:test';
import type { SessionEvent } from '@harnesys/studio-shared';
import { dropDeletedEvents } from './apply-deletions';
import type { SessionStoreState, ThreadHistoryWindow } from './session-types';

function userEvent(threadSeq: number, clientEventId: string): SessionEvent {
  return { type: 'user', text: 'START', clientEventId, threadSeq };
}

function liveDelta(runId: string, text: string): SessionEvent {
  return { type: 'reasoning-delta', text, id: `delta-${text}`, runId };
}

function usageEvent(threadSeq: number, runId: string): SessionEvent {
  return {
    type: 'model.usage',
    usage: { model: 'm', promptTokens: 1, generatedTokens: 1 },
    runId,
    threadSeq,
  } as SessionEvent;
}

const WINDOW: ThreadHistoryWindow = {
  minThreadSeq: 4,
  maxThreadSeq: 9,
  syncedThrough: 9,
  windowVersion: 2,
  hasMoreBefore: false,
  hasMoreAfter: false,
  hiddenRunsBefore: null,
  firstUserThreadSeq: null,
};

function stateWith(events: SessionEvent[]): SessionStoreState {
  const keys: Record<string, number> = {};
  const sentSkills: Record<string, string[]> = {};
  for (const event of events) {
    const clientEventId = 'clientEventId' in event ? event.clientEventId : undefined;
    if (clientEventId === undefined) {
      continue;
    }
    keys[`ce:${clientEventId}`] = 1;
    sentSkills[`ce:${clientEventId}`] = ['skill'];
  }
  return {
    events: { t1: events },
    feeds: {},
    viewedSeq: {},
    seenAt: { t1: keys },
    seqCeil: {},
    activeRuns: {},
    contentEpoch: {},
    sentSkills,
    history: { t1: { ...WINDOW } },
    touchedAt: {},
    mountedThreads: [],
    focusedThreadId: null,
  };
}

describe('dropDeletedEvents', () => {
  test('an open-ended range drops the events from the given seq onwards', () => {
    const state = stateWith([userEvent(4, 'a'), userEvent(5, 'b'), userEvent(9, 'c')]);
    const next = dropDeletedEvents(state, 't1', [{ from: 5, to: 0 }]);
    expect(next.events.t1?.map((event) => event.threadSeq)).toEqual([4]);
    expect(next.seenAt.t1).toEqual({ 'ce:a': 1 });
    expect(next.sentSkills).toEqual({ 'ce:a': ['skill'] });
    expect(next.history.t1?.windowVersion).toBe(WINDOW.windowVersion + 1);
  });

  test('a closed range drops exactly the events inside it', () => {
    const state = stateWith([userEvent(4, 'a'), userEvent(7, 'b'), userEvent(9, 'c')]);
    const next = dropDeletedEvents(state, 't1', [{ from: 7, to: 7 }]);
    expect(next.events.t1?.map((event) => event.threadSeq)).toEqual([4, 9]);
    expect(next.history.t1?.windowVersion).toBe(WINDOW.windowVersion + 1);
  });

  test('an open-ended truncation drops live-only events after the target', () => {
    const state = stateWith([
      userEvent(3, 'prev'),
      userEvent(4, 'a'),
      liveDelta('r-old', 'old answer'),
      usageEvent(5, 'r-old'),
    ]);
    const next = dropDeletedEvents(state, 't1', [{ from: 4, to: 0 }]);
    expect(next.events.t1?.map((event) => event.threadSeq)).toEqual([3]);
    expect(next.events.t1?.some((event) => event.type === 'reasoning-delta')).toBe(false);
  });

  test('a closed deletion never drops trailing live-only events', () => {
    const state = stateWith([
      userEvent(3, 'prev'),
      userEvent(4, 'a'),
      liveDelta('r-old', 'next answer'),
      usageEvent(5, 'r-old'),
    ]);
    const next = dropDeletedEvents(state, 't1', [{ from: 4, to: 5 }]);
    expect(next.events.t1?.map((event) => event.threadSeq)).toEqual([3, undefined]);
  });

  test('a closed middle removal keeps live-only events of a later run', () => {
    const state = stateWith([
      userEvent(4, 'a'),
      { type: 'error', code: 'failed', message: 'boom', threadSeq: 5 } as SessionEvent,
      liveDelta('r-new', 'new answer'),
      usageEvent(7, 'r-new'),
    ]);
    const next = dropDeletedEvents(state, 't1', [{ from: 5, to: 5 }]);
    expect(next.events.t1?.map((event) => event.threadSeq)).toEqual([4, undefined, 7]);
  });

  test('a range entirely below the loaded window drops nothing', () => {
    const state = stateWith([userEvent(4, 'a'), userEvent(9, 'c')]);
    const next = dropDeletedEvents(state, 't1', [{ from: 1, to: 3 }]);
    expect(next).toBe(state);
  });

  test('a thread without a loaded log is left untouched', () => {
    const state = stateWith([]);
    const next = dropDeletedEvents(state, 't1', [{ from: 1, to: 0 }]);
    expect(next).toBe(state);
  });
});
