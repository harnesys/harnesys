import { describe, expect, test } from 'bun:test';
import type { SessionEvent } from 'harnesys';
import { compactEvents, windowOfEvents } from './consolidate-thread-model.helpers.ts';
import { extractionPrompt } from './consolidate-thread-model.ts';
import { applyRunRatings, runRatingCountsOf } from './consolidate-thread-ratings.ts';

function toolEvent(runId: string, threadSeq: number, output: string): SessionEvent {
  return {
    type: 'tool',
    phase: 'completed',
    toolCallId: `call-${threadSeq}`,
    name: 'lookup',
    output,
    runId,
    seq: 1,
    threadSeq,
  };
}

const USER: SessionEvent = { type: 'user', text: 'question' };
const DISLIKED = toolEvent('run-disliked', 2, 'disliked output');
const LIKED = toolEvent('run-liked', 3, 'liked output');
const NEUTRAL = toolEvent('run-neutral', 4, 'neutral output');

describe('thread message ratings in consolidation', () => {
  test('drops disliked runs and marks liked runs in the selection', () => {
    const ratings = runRatingCountsOf([
      { runId: 'run-disliked', likes: 0, dislikes: 1 },
      { runId: 'run-liked', likes: 2, dislikes: 0 },
      { runId: 'run-neutral', likes: 1, dislikes: 1 },
    ]);
    const selection = applyRunRatings([USER, DISLIKED, LIKED, NEUTRAL], ratings);
    expect(selection.pending).toEqual([USER, LIKED, NEUTRAL]);
    expect([...selection.likedRunIds]).toEqual(['run-liked']);
    expect([...selection.dislikedRunIds]).toEqual(['run-disliked']);
  });

  test('liked runs win the extraction window when limits are tight', () => {
    const pending = [NEUTRAL, LIKED];
    const selected = windowOfEvents(pending, 1, 0, new Set(['run-liked']));
    expect(selected).toEqual([LIKED]);
  });

  test('marks liked events in the extraction prompt and leaves neutral events unmarked', () => {
    const liked = new Set(['run-liked']);
    const compact = compactEvents([LIKED, NEUTRAL], liked);
    expect(compact[0]).toMatchObject({ type: 'tool', liked: true });
    expect(compact[1]).not.toHaveProperty('liked');
    expect(extractionPrompt([LIKED, NEUTRAL], liked)).toContain('"liked":true');
  });
});
