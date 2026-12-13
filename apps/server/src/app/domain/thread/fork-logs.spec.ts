import { describe, expect, test } from 'bun:test';
import type { SessionEvent } from 'harnesys';
import {
  type BranchThreadRef,
  collectInheritedEvents,
  cutParentEvents,
  seedMessagesFromEvents,
} from './fork-logs.ts';

function user(text: string, runId: string, seq: number): SessionEvent {
  return { type: 'user', text, runId, seq } as SessionEvent;
}

function answer(text: string, runId: string, seq: number): SessionEvent {
  return {
    type: 'model.usage',
    usage: { model: 'm', promptTokens: 1, generatedTokens: 1 },
    text,
    runId,
    seq,
  } as SessionEvent;
}

describe('cutParentEvents', () => {
  test('cuts through the end of the fork run', () => {
    const events = [
      user('a', 'r1', 1),
      answer('A', 'r1', 2),
      user('b', 'r2', 3),
      answer('B', 'r2', 4),
    ];
    expect(cutParentEvents(events, 'r1')).toEqual(events.slice(0, 2));
  });

  test('falls back to event id match', () => {
    const withIds = [
      { type: 'user', text: 'a', clientEventId: 'c1' },
      { type: 'user', text: 'b', clientEventId: 'c2' },
    ] as SessionEvent[];
    expect(cutParentEvents(withIds, 'c1')).toEqual(withIds.slice(0, 1));
  });

  test('returns empty when fork point is unknown', () => {
    expect(cutParentEvents([user('a', 'r1', 1)], 'missing')).toEqual([]);
  });
});

describe('seedMessagesFromEvents', () => {
  test('groups user prompts and assistant block text', () => {
    const events = [
      user('a', 'r1', 1),
      answer('A1', 'r1', 2),
      answer('A2', 'r1', 3),
      user('b', 'r2', 4),
    ];
    expect(seedMessagesFromEvents(events)).toEqual([
      { role: 'user', content: 'a', src: { runId: 'r1', seq: 1 } },
      { role: 'assistant', content: 'A1A2', src: { runId: 'r1', seq: 2 } },
      { role: 'user', content: 'b', src: { runId: 'r2', seq: 4 } },
    ]);
  });

  test('skips empty and memory-purpose usage blocks', () => {
    const events = [
      user('a', 'r1', 1),
      answer('', 'r1', 2),
      {
        type: 'model.usage',
        usage: { model: 'm', promptTokens: 1, generatedTokens: 1 },
        text: 'consolidation note',
        purpose: 'memory.consolidate',
        runId: 'r1',
        seq: 3,
      } as SessionEvent,
    ];
    expect(seedMessagesFromEvents(events)).toEqual([
      { role: 'user', content: 'a', src: { runId: 'r1', seq: 1 } },
    ]);
  });
});

describe('collectInheritedEvents', () => {
  test('walks nested branches', async () => {
    const threads = new Map<string, BranchThreadRef>([
      ['child', { id: 'child', parentThreadId: 'mid', forkAt: 'rm' }],
      ['mid', { id: 'mid', parentThreadId: 'root', forkAt: 'rr' }],
      ['root', { id: 'root', parentThreadId: null, forkAt: null }],
    ]);
    const stored = new Map<string, SessionEvent[]>([
      ['root', [user('a', 'rr', 1), answer('A', 'rr', 2), user('late', 'rx', 3)]],
      ['mid', [user('m', 'rm', 1)]],
    ]);
    const inherited = await collectInheritedEvents(
      (id) => Promise.resolve(stored.get(id) ?? []),
      async (id) => threads.get(id),
      { id: 'child', parentThreadId: 'mid', forkAt: 'rm' },
    );
    expect(inherited).toEqual([user('a', 'rr', 1), answer('A', 'rr', 2), user('m', 'rm', 1)]);
  });

  test('returns empty for root threads and missing parents', async () => {
    const none = await collectInheritedEvents(
      () => Promise.resolve([]),
      async () => undefined,
      { id: 'lonely', parentThreadId: 'gone', forkAt: 'r' },
    );
    expect(none).toEqual([]);
  });
});
