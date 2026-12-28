import { describe, expect, test } from 'bun:test';
import type { FeedEntry } from '@harnesys/contracts';
import { groupEntriesByDay } from './feed-day-groups';

function makeEntry(id: string, occurredAt: string): FeedEntry {
  return {
    id,
    eventType: 'test',
    category: 'test',
    title: id,
    body: '',
    blocks: [],
    severity: 'info',
    facets: {
      eventType: 'test',
      category: 'test',
      severity: 'info',
      sourceId: null,
      boardId: null,
      workflowId: null,
      agentId: null,
      actorId: null,
      tags: [],
    },
    refs: {
      threadId: null,
      issueId: null,
      boardId: null,
      workflowId: null,
      workflowRunId: null,
      sourceId: null,
      approvalId: null,
    },
    actorId: null,
    actorKind: 'system',
    actorLabel: 'System',
    occurredAt,
    createdAt: occurredAt,
    attachments: [],
  };
}

describe('groupEntriesByDay', () => {
  test('groups entries by day in the requested timezone', () => {
    const entries = [
      makeEntry('a', '2026-01-01T02:00:00.000Z'),
      makeEntry('b', '2026-01-01T23:00:00.000Z'),
    ];
    const utc = groupEntriesByDay(entries, 'UTC', new Date('2026-01-02T12:00:00.000Z'));
    expect(utc.map((group) => group.key)).toEqual(['2026-01-01']);
    expect(utc[0]?.entries.map((entry) => entry.id)).toEqual(['a', 'b']);

    const newYork = groupEntriesByDay(
      entries,
      'America/New_York',
      new Date('2026-01-02T12:00:00.000Z'),
    );
    expect(newYork.map((group) => group.key)).toEqual(['2025-12-31', '2026-01-01']);
    expect(newYork.map((group) => group.entries.map((entry) => entry.id))).toEqual([['a'], ['b']]);
  });

  test('computes today and yesterday labels in the org timezone', () => {
    const entry = [makeEntry('entry', '2025-12-31T12:00:00.000Z')];
    const now = new Date('2026-01-01T02:00:00.000Z');
    expect(groupEntriesByDay(entry, 'America/New_York', now)[0]?.label).toBe('Today');
    expect(groupEntriesByDay(entry, 'UTC', now)[0]?.label).toBe('Yesterday');
  });
});
