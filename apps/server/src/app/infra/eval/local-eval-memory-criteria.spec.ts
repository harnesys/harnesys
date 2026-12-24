import { describe, expect, test } from 'bun:test';
import type { EvalMemorySnapshot } from '../../domain/eval/eval-grader.port.ts';
import { type EvalMemoryCriterion, evaluateMemoryCriterion } from './local-eval-memory-criteria.ts';

function criterionOf(input: EvalMemoryCriterion): EvalMemoryCriterion {
  return input;
}

const snapshot: EvalMemorySnapshot = {
  capturedAt: '2026-01-01T00:00:00.000Z',
  facts: [
    { key: 'city', text: 'User lives in Paris', scope: 'long' },
    { key: 'note', text: 'Prefers tea', scope: 'session' },
    { key: 'city', text: 'Likes Paris', scope: 'session' },
  ],
  turnSnapshots: [
    { afterTurn: 1, facts: [{ key: 'city', text: 'User lives in Paris', scope: 'long' }] },
    { afterTurn: 2, facts: [{ key: 'note', text: 'Prefers tea', scope: 'session' }] },
  ],
};

describe('memory eval criteria', () => {
  test('memory_has filters by exact key, case-insensitive text substring and scope', () => {
    const criterion = criterionOf({
      id: 'm-has',
      kind: 'memory_has',
      key: 'city',
      textContains: 'pArIs',
      scope: 'long',
    });
    const passed = evaluateMemoryCriterion(criterion, snapshot);
    expect(passed).toMatchObject({ passed: true, rationale: 'memory_has_match' });
    expect(passed.evidence).toMatchObject({
      reason: 'memory_has_match',
      matchedCount: 1,
      requiredCount: 1,
      afterTurn: null,
      capturedAt: snapshot.capturedAt,
      filters: { key: 'city', textContains: 'pArIs', scope: 'long' },
      matchedFacts: [{ key: 'city', text: 'User lives in Paris', scope: 'long' }],
    });

    const failed = evaluateMemoryCriterion(
      criterionOf({ id: 'm-has-miss', kind: 'memory_has', key: 'city', scope: 'session' }),
      { ...snapshot, facts: snapshot.facts.filter((fact) => fact.scope === 'long') },
    );
    expect(failed).toMatchObject({ passed: false, rationale: 'memory_has_no_match' });
    expect(failed.evidence).toMatchObject({ matchedCount: 0, matchedFacts: [] });
  });

  test('memory_has honors atLeast and reports insufficient matches', () => {
    const criterion = criterionOf({
      id: 'm-has-two',
      kind: 'memory_has',
      textContains: 'paris',
      atLeast: 3,
    });
    const result = evaluateMemoryCriterion(criterion, snapshot);
    expect(result).toMatchObject({ passed: false, rationale: 'memory_has_below_minimum' });
    expect(result.evidence).toMatchObject({ matchedCount: 2, requiredCount: 3 });
  });

  test('memory_absent is the negation of selector matches', () => {
    const present = evaluateMemoryCriterion(
      criterionOf({ id: 'm-absent-fail', kind: 'memory_absent', key: 'city', scope: 'session' }),
      snapshot,
    );
    expect(present).toMatchObject({ passed: false, rationale: 'memory_present_forbidden' });
    expect(present.evidence).toMatchObject({ matchedCount: 1 });

    const absent = evaluateMemoryCriterion(
      criterionOf({ id: 'm-absent-pass', kind: 'memory_absent', key: 'missing' }),
      snapshot,
    );
    expect(absent).toMatchObject({ passed: true, rationale: 'memory_absent' });
    expect(absent.evidence).toMatchObject({ matchedCount: 0, matchedFacts: [] });
  });

  test('memory_count filters by key/scope then compares exact counts', () => {
    const eq = evaluateMemoryCriterion(
      criterionOf({ id: 'm-count-eq', kind: 'memory_count', scope: 'session', op: 'eq', value: 2 }),
      snapshot,
    );
    expect(eq).toMatchObject({ passed: true, rationale: 'memory_count_satisfied' });
    expect(eq.evidence).toMatchObject({
      matchedCount: 2,
      op: 'eq',
      expectedCount: 2,
      reason: 'memory_count_satisfied',
    });

    const gte = evaluateMemoryCriterion(
      criterionOf({ id: 'm-count-gte', kind: 'memory_count', key: 'city', op: 'gte', value: 3 }),
      snapshot,
    );
    expect(gte).toMatchObject({ passed: false, rationale: 'memory_count_unsatisfied' });
    expect(gte.evidence).toMatchObject({ matchedCount: 2, op: 'gte', expectedCount: 3 });

    const lte = evaluateMemoryCriterion(
      criterionOf({ id: 'm-count-lte', kind: 'memory_count', key: 'city', op: 'lte', value: 2 }),
      snapshot,
    );
    expect(lte).toMatchObject({ passed: true, rationale: 'memory_count_satisfied' });
  });

  test('missing snapshot returns inconclusive null passed/score-equivalent rationale', () => {
    for (const missing of [undefined, null]) {
      const result = evaluateMemoryCriterion(
        criterionOf({ id: 'm-missing', kind: 'memory_has', textContains: 'paris' }),
        missing,
      );
      expect(result).toMatchObject({
        passed: null,
        rationale: 'memory_snapshot_missing',
      });
      expect(result.evidence).toMatchObject({
        reason: 'memory_snapshot_missing',
        afterTurn: null,
      });
    }
  });

  test('afterTurn selects the matching per-turn snapshot and defaults to final facts', () => {
    const turnOne = evaluateMemoryCriterion(
      criterionOf({
        id: 'm-turn-1',
        kind: 'memory_has',
        textContains: 'paris',
        afterTurn: 1,
      }),
      snapshot,
    );
    expect(turnOne).toMatchObject({ passed: true, rationale: 'memory_has_match' });
    expect(turnOne.evidence).toMatchObject({ afterTurn: 1, matchedCount: 1 });

    const finalDefault = evaluateMemoryCriterion(
      criterionOf({ id: 'm-final', kind: 'memory_has', key: 'city', scope: 'long' }),
      snapshot,
    );
    expect(finalDefault).toMatchObject({ passed: true });

    const turnTwoAbsent = evaluateMemoryCriterion(
      criterionOf({
        id: 'm-turn-2',
        kind: 'memory_absent',
        textContains: 'paris',
        afterTurn: 2,
      }),
      snapshot,
    );
    expect(turnTwoAbsent).toMatchObject({ passed: true, rationale: 'memory_absent' });

    const missingTurn = evaluateMemoryCriterion(
      criterionOf({ id: 'm-turn-3', kind: 'memory_count', op: 'eq', value: 0, afterTurn: 3 }),
      snapshot,
    );
    expect(missingTurn).toMatchObject({
      passed: null,
      rationale: 'memory_turn_snapshot_missing',
    });
    expect(missingTurn.evidence).toMatchObject({
      reason: 'memory_turn_snapshot_missing',
      afterTurn: 3,
    });
  });
});
