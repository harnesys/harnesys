import { describe, expect, test } from 'bun:test';
import type { PendingSessionEvent, RunEventStore, SessionEvent } from 'harnesys';
import { parseExtractionFacts, windowOfEvents } from './consolidate-thread-model.helpers.ts';
import { appendConsolidationEvents, planFactDecisions } from './consolidate-thread-model.ts';
import {
  applyConfidenceThreshold,
  filterCandidatesByConfidence,
  parseConsolidationVerdict,
} from './consolidation-decisions.ts';

const CANDIDATES = [{ text: 'alpha', scope: 'long' as const, importance: 5 }];
const CONTEXT = [{ id: 'fact-1', text: 'existing', key: null }];

describe('invalid existingId is skipped', () => {
  test('update and supersede with unknown existingId produce no writes', () => {
    const plan = planFactDecisions({
      context: CONTEXT,
      candidates: CANDIDATES,
      decisions: [
        { index: 0, action: 'update', existingId: 'ghost', text: 'x', importance: 5 },
        { index: 0, action: 'supersede', existingId: 'ghost', text: 'y', importance: 5 },
      ],
      source: 'agent',
      scopeOf: () => 'long',
    });
    expect(plan.writes).toEqual([]);
    expect(plan.added).toBe(0);
    expect(plan.updated).toBe(0);
    expect(plan.skipped).toBe(2);
  });

  test('valid existingId still updates', () => {
    const plan = planFactDecisions({
      context: CONTEXT,
      candidates: CANDIDATES,
      decisions: [{ index: 0, action: 'update', existingId: 'fact-1', text: 'refined' }],
      source: 'agent',
      scopeOf: () => 'long',
    });
    expect(plan.updated).toBe(1);
    expect(plan.writes[0]).toMatchObject({ action: 'update', factId: 'fact-1' });
  });
});

describe('consolidateMinConfidence thresholding', () => {
  test('extraction confidence is parsed and filtered by threshold', () => {
    const raw = JSON.stringify({
      facts: [
        { text: 'confident', scope: 'long', importance: 7, confidence: 0.9 },
        { text: 'unsure', scope: 'long', importance: 5, confidence: 0.2 },
        { text: 'no confidence', scope: 'long', importance: 5 },
      ],
    });
    const parsed = parseExtractionFacts(raw);
    expect(parsed.map((candidate) => candidate.confidence)).toEqual([0.9, 0.2, undefined]);
    expect(filterCandidatesByConfidence(parsed, 0.5).map((c) => c.text)).toEqual([
      'confident',
      'no confidence',
    ]);
    expect(filterCandidatesByConfidence(parsed, 0)).toHaveLength(3);
  });

  test('decisions below threshold become noop/skipped, absent confidence passes', () => {
    const raw = JSON.stringify({
      decisions: [
        { index: 0, action: 'ADD', text: 'low', confidence: 0.1 },
        { index: 0, action: 'ADD', text: 'high', confidence: 0.8 },
        { index: 0, action: 'ADD', text: 'missing' },
      ],
    });
    const parsed = parseConsolidationVerdict(raw, CANDIDATES);
    expect(parsed.map((decision) => decision.confidence)).toEqual([0.1, 0.8, undefined]);
    const filtered = applyConfidenceThreshold(parsed, 0.5);
    expect(filtered.map((decision) => decision.action)).toEqual(['noop', 'add', 'add']);
    expect(applyConfidenceThreshold(parsed, 0)).toBe(parsed);
  });
});

function userEvent(text: string): SessionEvent {
  return { type: 'user', text };
}

describe('appendConsolidationEvents', () => {
  test('skips no-change passes and emits one event when facts changed', () => {
    const calls: PendingSessionEvent[][] = [];
    const events: RunEventStore = {
      next: () => 0,
      append: async () => [],
      tail: async () => [],
      latestSeq: async () => 0,
      listByRun: async () => [],
      listByThread: async () => [],
      eventAt: async () => null,
      hasRun: async () => false,
      appendForThread: (_threadId, _runId, pending) => {
        calls.push(pending);
        return [];
      },
      truncateThreadFrom: async () => ({
        cutoff: { type: 'user', text: '' },
        lastThreadSeq: 0,
        removedEvents: 0,
        removedRunIds: [],
        remainingUserCount: 0,
      }),
      removeEvent: async () => null,
      removeEventRange: async () => null,
    };
    const base = { threadId: 'thread-1', runId: 'run-1', agentId: 'agent-1' };
    appendConsolidationEvents(events, {
      ...base,
      counts: { added: 0, updated: 0, superseded: 0, skipped: 2, supersededPairs: [], wrote: [] },
    });
    appendConsolidationEvents(events, {
      ...base,
      counts: { added: 1, updated: 0, superseded: 0, skipped: 0, supersededPairs: [], wrote: [] },
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.[0]).toMatchObject({
      type: 'memory',
      subtype: 'memory.consolidated',
      added: 1,
    });
  });
});

describe('extraction event window limits', () => {
  test('maxEvents caps the number of events', () => {
    const events = [userEvent('one'), userEvent('two'), userEvent('three')];
    expect(windowOfEvents(events, 2, 0)).toHaveLength(2);
  });

  test('maxInputChars stops before exceeding the text budget', () => {
    const events = [
      userEvent('a'.repeat(40)),
      userEvent('b'.repeat(40)),
      userEvent('c'.repeat(40)),
    ];
    const window = windowOfEvents(events, 200, 90);
    expect(window.length).toBe(1);
    expect(windowOfEvents(events, 200, 0)).toHaveLength(3);
  });
});
