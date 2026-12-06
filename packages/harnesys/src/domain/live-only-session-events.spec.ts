import { describe, expect, test } from 'bun:test';
import type { SessionEvent } from '../ports/session-events.ts';
import { isLiveOnlySessionEvent } from './live-only-session-events.ts';

function eventOf(type: string): SessionEvent {
  return { type } as SessionEvent;
}

describe('isLiveOnlySessionEvent', () => {
  test('marks text and reasoning deltas as live-only', () => {
    expect(isLiveOnlySessionEvent(eventOf('text-delta'))).toBe(true);
    expect(isLiveOnlySessionEvent(eventOf('reasoning-delta'))).toBe(true);
  });

  test('leaves journaled block events alone', () => {
    expect(isLiveOnlySessionEvent(eventOf('user'))).toBe(false);
    expect(isLiveOnlySessionEvent(eventOf('model.usage'))).toBe(false);
    expect(isLiveOnlySessionEvent(eventOf('tool'))).toBe(false);
    expect(isLiveOnlySessionEvent(eventOf('run.completed'))).toBe(false);
  });
});
