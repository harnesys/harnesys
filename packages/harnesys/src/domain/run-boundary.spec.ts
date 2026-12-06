import { describe, expect, test } from 'bun:test';
import { isDurableBoundaryCommit, RUN_TERMINAL_STATUSES } from './run-boundary.ts';
import type { Event, Snapshot } from './snapshot.ts';

function snapOf(status: string): Snapshot {
  return {
    sessionId: 'thread-1',
    runId: 'run-1',
    definitionHash: 'h',
    planHash: 'p',
    sequence: 4,
    status,
    runtimeVersion: '0.3.0',
    initialInput: null,
    state: {},
    cursor: { nodes: {} },
  };
}

function eventOf(type: string): Event {
  return {
    eventId: `ev-${type}`,
    type,
    timestamp: 1,
    sessionId: 'thread-1',
    runId: 'run-1',
    agentId: 'agent-1',
    sequence: 4,
  };
}

describe('isDurableBoundaryCommit', () => {
  test('terminal lifecycle statuses are durable boundaries', () => {
    for (const status of RUN_TERMINAL_STATUSES) {
      expect(isDurableBoundaryCommit(snapOf(status), [])).toBe(true);
    }
  });

  test('budget and timeout snapshot statuses are terminal', () => {
    expect(isDurableBoundaryCommit(snapOf('budget_exceeded'), [])).toBe(true);
    expect(isDurableBoundaryCommit(snapOf('timed_out'), [])).toBe(true);
  });

  test('an interrupt cursor is a durable boundary', () => {
    const snapshot = snapOf('running');
    snapshot.cursor.interrupt = {
      interruptId: 'ask-1',
      reason: 'allow?',
      resumeSchema: {},
      nodeId: 'act',
    };
    expect(isDurableBoundaryCommit(snapshot, [])).toBe(true);
  });

  test('model, compaction, and tool boundary events are durable', () => {
    for (const type of [
      'model.completed',
      'compaction.completed',
      'tool.completed',
      'tool.failed',
      'tool.skipped',
    ]) {
      expect(isDurableBoundaryCommit(snapOf('running'), [eventOf(type)])).toBe(true);
    }
  });

  test('model chunks and delta-only commits are memory-only', () => {
    expect(isDurableBoundaryCommit(snapOf('running'), [eventOf('model.chunk')])).toBe(false);
    expect(
      isDurableBoundaryCommit(snapOf('running'), [
        eventOf('model.delta'),
        eventOf('model.reasoning'),
      ]),
    ).toBe(false);
  });

  test('a non-terminal commit without boundary events is memory-only', () => {
    expect(isDurableBoundaryCommit(snapOf('running'), [])).toBe(false);
    expect(isDurableBoundaryCommit(snapOf('running'), [eventOf('tool.requested')])).toBe(false);
    expect(isDurableBoundaryCommit(snapOf('running'), [eventOf('compaction.started')])).toBe(false);
  });

  test('a mixed commit is durable when any event is a boundary', () => {
    expect(
      isDurableBoundaryCommit(snapOf('running'), [
        eventOf('model.chunk'),
        eventOf('model.completed'),
      ]),
    ).toBe(true);
  });
});
