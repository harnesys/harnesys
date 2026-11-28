import { describe, expect, test } from 'bun:test';
import type { RuleGuard } from '@harnesys/contracts';
import {
  blockingFailures,
  evaluateGuards,
  type GuardContext,
  joinGuardReasons,
  skipFailures,
} from './guard.ts';

function context(parts: Partial<GuardContext> = {}): GuardContext {
  return {
    sourceId: 'src-1',
    branch: 'main',
    labels: [],
    hasOpenBlockers: false,
    labelExists: () => true,
    ...parts,
  };
}

const guards: RuleGuard[] = [
  { check: { type: 'has_source' }, onFail: 'block' },
  { check: { type: 'has_branch' }, onFail: 'skip' },
  { check: { type: 'has_label', labelId: 'label-1' }, onFail: 'needs_owner' },
  { check: { type: 'has_not_label', labelId: 'label-2' }, onFail: 'block' },
  { check: { type: 'no_open_blockers' }, onFail: 'skip' },
];

describe('evaluateGuards', () => {
  test('all checks pass on a fully prepared issue', () => {
    expect(
      evaluateGuards(guards, context({ labels: ['label-1'], hasOpenBlockers: false })),
    ).toEqual([]);
  });

  test('has_source and has_branch fail with default reasons', () => {
    const failures = evaluateGuards(guards.slice(0, 2), context({ sourceId: null, branch: ' ' }));
    expect(failures.map((failure) => failure.reason)).toEqual([
      'a source repository is required',
      'a branch is required',
    ]);
  });

  test('has_label fails on a dead label ref', () => {
    const failures = evaluateGuards(
      [{ check: { type: 'has_label', labelId: 'label-1' }, onFail: 'block' }],
      context({ labelExists: () => false }),
    );
    expect(failures).toEqual([{ reason: 'a required label is missing', onFail: 'block' }]);
  });

  test('has_not_label fails on a present label and on a dead label ref', () => {
    const guard: RuleGuard[] = [
      { check: { type: 'has_not_label', labelId: 'label-2' }, onFail: 'block' },
    ];
    expect(evaluateGuards(guard, context({ labels: ['label-2'] }))).toEqual([
      { reason: 'a forbidden label is present', onFail: 'block' },
    ]);
    expect(evaluateGuards(guard, context({ labelExists: () => false }))).toHaveLength(1);
    expect(evaluateGuards(guard, context())).toEqual([]);
  });

  test('no_open_blockers fails when blockers are open', () => {
    const failures = evaluateGuards(
      [{ check: { type: 'no_open_blockers' }, onFail: 'skip' }],
      context({ hasOpenBlockers: true }),
    );
    expect(failures).toEqual([{ reason: 'open blockers must be resolved first', onFail: 'skip' }]);
  });

  test('blocking and skip classification partitions failures', () => {
    const failures = evaluateGuards(guards, context({ sourceId: null, hasOpenBlockers: true }));
    expect(blockingFailures(failures).map((failure) => failure.onFail)).toEqual([
      'block',
      'needs_owner',
    ]);
    expect(skipFailures(failures)).toHaveLength(1);
    expect(joinGuardReasons(failures)).toBe(failures.map((failure) => failure.reason).join('; '));
  });
});
