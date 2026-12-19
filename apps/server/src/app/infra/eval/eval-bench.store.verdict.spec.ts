import { describe, expect, test } from 'bun:test';
import { evalVerdictNeedsReset, evalVerdictResetPatch } from './eval-bench.store.bench.ts';

describe('eval verdict reset', () => {
  test('resets stored verdicts, including stale notes', () => {
    expect(evalVerdictNeedsReset({ outcome: 'winner', winnerParticipantId: 'p1', notes: '' })).toBe(
      true,
    );
    expect(
      evalVerdictNeedsReset({ outcome: 'pending', winnerParticipantId: null, notes: 'old' }),
    ).toBe(true);
    expect(
      evalVerdictNeedsReset({ outcome: 'pending', winnerParticipantId: null, notes: '' }),
    ).toBe(false);
  });

  test('clears outcome, winner, notes and timestamp when a new run starts', () => {
    expect(evalVerdictResetPatch('2026-12-19T00:00:00.000Z')).toEqual({
      verdict_outcome: 'pending',
      verdict_winner_participant_id: null,
      verdict_notes: '',
      verdict_updated_at: null,
      updated_at: '2026-12-19T00:00:00.000Z',
    });
  });
});
