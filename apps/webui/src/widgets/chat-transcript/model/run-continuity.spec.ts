import { describe, expect, test } from 'bun:test';
import type { SessionEvent } from '@harnesys/studio-shared';
import type { FeedRun, FeedSegment } from '@/entities/session';
import { runContinuityStates } from './run-continuity.ts';

function userSegment(text: string, origin?: string): FeedSegment {
  return {
    key: text,
    kind: 'user',
    event: {
      type: 'user',
      text,
      origin,
    },
  };
}

function wakeSegment(text = 'background report'): FeedSegment {
  return userSegment(text, 'background-agent');
}

function textSegment(key: string): FeedSegment {
  return { key, kind: 'text', id: key, text: key };
}

function run(key: string, agentId: string, segments: FeedSegment[]): FeedRun {
  return {
    key,
    id: null,
    runId: key,
    error: null,
    terminal: 'done',
    firstThreadSeq: null,
    lastThreadSeq: null,
    events: [{ type: 'run.completed', agentId } satisfies SessionEvent],
    segments,
    hasInFlight: false,
  };
}

describe('run continuity', () => {
  test('merges consecutive same-agent runs without a human message', () => {
    const states = runContinuityStates([
      run('a', 'genie', [wakeSegment(), textSegment('one')]),
      run('b', 'genie', [wakeSegment(), textSegment('two')]),
      run('c', 'genie', [wakeSegment(), textSegment('three')]),
    ]);
    expect(states.map((state) => state.continuesFromPrevious)).toEqual([false, true, true]);
    expect(states.map((state) => state.showMessageActions)).toEqual([false, false, true]);
  });

  test('starts a new group after a human message', () => {
    const states = runContinuityStates([
      run('a', 'genie', [textSegment('one')]),
      run('b', 'genie', [userSegment('hello'), textSegment('two')]),
      run('c', 'genie', [wakeSegment(), textSegment('three')]),
    ]);
    expect(states.map((state) => state.continuesFromPrevious)).toEqual([false, false, true]);
    expect(states.map((state) => state.showMessageActions)).toEqual([true, false, true]);
  });

  test('does not merge runs from different agents', () => {
    const states = runContinuityStates([
      run('a', 'genie', [textSegment('one')]),
      run('b', 'scout', [wakeSegment(), textSegment('two')]),
    ]);
    expect(states.map((state) => state.continuesFromPrevious)).toEqual([false, false]);
  });
});
