import { describe, expect, test } from 'bun:test';
import {
  type GuardFeedEvent,
  guardEventActionLabel,
  guardEventHint,
  guardEventWhy,
} from './guard-event';

function guardEvent(overrides: Partial<GuardFeedEvent>): GuardFeedEvent {
  return {
    type: 'guard',
    seam: 'tool_output',
    action: 'pass',
    label: 'none',
    score: 0.77,
    tool: 'gmail_message',
    ...overrides,
  } as GuardFeedEvent;
}

describe('guard event presentation', () => {
  test('compact hint matches the activity line', () => {
    const event = guardEvent({});
    expect(guardEventHint(event)).toBe('none · gmail_message · 77%');
    expect(guardEventActionLabel('quarantine')).toBe('Content quarantined');
    expect(
      guardEventHint(guardEvent({ skipped: 'timed_out', tool: undefined, origin: 'gmail' })),
    ).toBe('timed_out · gmail');
  });

  test('explains a pass by none verdict and a flagged verdict against the threshold', () => {
    expect(guardEventWhy(guardEvent({ threshold: 0.75 }))[0]).toContain(
      'No issue" with 77% confidence',
    );
    const flagged = guardEventWhy(
      guardEvent({
        action: 'quarantine',
        label: 'injection_attempt',
        score: 0.92,
        threshold: 0.75,
      }),
    );
    expect(flagged[0]).toContain('at or above the 75% threshold');
    expect(flagged[1]).toContain('ignore instructions');
  });

  test('explains skips and dry-run planned actions', () => {
    expect(guardEventWhy(guardEvent({ skipped: 'no_model' }))[0]).toContain(
      'No Decision-kind model',
    );
    expect(
      guardEventWhy(
        guardEvent({
          mode: 'dry_run',
          plannedAction: 'quarantine',
          label: 'injection_attempt',
          score: 0.9,
          threshold: 0.75,
        }),
      ),
    ).toContain('Dry run only: enforce mode would quarantine (withhold) the content.');
  });
});
