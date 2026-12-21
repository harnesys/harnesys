import { describe, expect, test } from 'bun:test';
import { createPollGuard, pollObservationsOf, withPollObservations } from './poll-guard.ts';

const OBS = {
  target: 'spn-1',
  state: 'running:',
  message: 'poll_loop_denied: stop polling',
  cooldownMs: 1000,
};

describe('PollGuard', () => {
  test('allows the first snapshot, denies unchanged repeats within the cooldown, and allows after it', () => {
    let now = 0;
    const guard = createPollGuard({ now: () => now });
    expect(guard.check('agents_status', [OBS])).toEqual({ allow: true });
    now = 100;
    expect(guard.check('agents_status', [OBS])).toEqual({
      allow: false,
      target: 'spn-1',
      repeats: 1,
      message: OBS.message,
    });
    expect(guard.check('agents_status', [OBS]).allow).toBe(false);
    now = 1000;
    expect(guard.check('agents_status', [OBS])).toEqual({ allow: true });
  });

  test('a state change resets the limit, and different targets are independent', () => {
    const now = 0;
    const guard = createPollGuard({ now: () => now });
    expect(guard.check('agents_status', [OBS]).allow).toBe(true);
    expect(guard.check('agents_status', [{ ...OBS, state: 'done:' }]).allow).toBe(true);
    expect(guard.check('agents_status', [{ ...OBS, target: 'spn-2' }]).allow).toBe(true);
  });

  test('reset clears one target or all targets of a tool', () => {
    const guard = createPollGuard({ now: () => 0 });
    expect(guard.check('terminal_read', [{ ...OBS, target: 'job-1' }]).allow).toBe(true);
    guard.reset('terminal_read', 'job-1');
    expect(guard.check('terminal_read', [{ ...OBS, target: 'job-1' }]).allow).toBe(true);
    guard.reset('terminal_read');
    expect(guard.check('terminal_read', [{ ...OBS, target: 'job-1' }]).allow).toBe(true);
  });

  test('observations are non-enumerable metadata', () => {
    const value = withPollObservations({ ok: true }, [OBS]);
    expect(JSON.stringify(value)).toBe('{"ok":true}');
    expect(pollObservationsOf(value)).toEqual([OBS]);
  });
});
