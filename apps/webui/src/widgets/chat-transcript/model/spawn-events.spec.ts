import { describe, expect, test } from 'bun:test';
import type { SessionEvent } from '@harnesys/studio-shared';
import { mergeSpawnSubtreeEvents } from './spawn-events';

function ev(
  threadSeq: number,
  runId: string | undefined,
  type: string,
  extra: Record<string, unknown> = {},
): SessionEvent {
  return { type, threadSeq, ...(runId === undefined ? {} : { runId }), ...extra } as SessionEvent;
}

describe('mergeSpawnSubtreeEvents', () => {
  const spawnId = 'run-child';
  const snapshot: SessionEvent[] = [
    ev(2, 'run-root', 'agent.spawned', { spawnId }),
    ev(3, 'run-child', 'user', { text: 'task' }),
  ];

  test('adds live child events and parent completion markers, excludes siblings', () => {
    const live: SessionEvent[] = [
      ...snapshot,
      ev(4, 'run-other', 'user', { text: 'sibling' }),
      ev(5, 'run-child', 'text-delta', { delta: 'done' }),
      ev(6, 'run-root', 'agent.completed', { spawnId }),
      ev(7, 'run-root', 'agent.completed', { spawnId: 'run-other' }),
    ];
    const merged = mergeSpawnSubtreeEvents(snapshot, live, spawnId);
    expect(merged.map((event) => event.threadSeq)).toEqual([2, 3, 5, 6]);
    expect(merged.filter((event) => event.runId === 'run-other')).toHaveLength(0);
  });

  test('includes nested descendants discovered from live spawn events', () => {
    const live: SessionEvent[] = [
      ...snapshot,
      ev(4, 'run-child', 'agent.spawned', { spawnId: 'run-grand' }),
      ev(5, 'run-grand', 'user', { text: 'nested task' }),
      ev(6, 'run-grand', 'run.completed'),
    ];
    const merged = mergeSpawnSubtreeEvents(snapshot, live, spawnId);
    expect(merged.map((event) => event.threadSeq)).toEqual([2, 3, 4, 5, 6]);
  });

  test('deduplicates events that are present in both snapshot and live arrays', () => {
    const merged = mergeSpawnSubtreeEvents(snapshot, [...snapshot], spawnId);
    expect(merged).toHaveLength(2);
  });
});
