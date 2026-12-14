import { describe, expect, test } from 'bun:test';
import type { RunCapacityScopeKind } from '@harnesys/contracts';
import {
  columnScopeId,
  evaluateRunCapacity,
  isScopeFull,
  type RunCapacityScope,
  type RunCapacityUsage,
} from './run-capacity.ts';

const EMPTY_USAGE: RunCapacityUsage = {
  organization: { busy: 0, queued: 0 },
  board: { busy: 0, queued: 0 },
  column: { busy: 0, queued: 0 },
  agent: { busy: 0, queued: 0 },
};

function scope(
  kind: RunCapacityScopeKind,
  limit: number | null,
  label: string = kind,
): RunCapacityScope {
  return { kind, id: `${kind}-1`, label, limit };
}

function usage(overrides: Partial<RunCapacityUsage>): RunCapacityUsage {
  return { ...EMPTY_USAGE, ...overrides };
}

describe('scope fullness and column scope id', () => {
  test('an absent limit is never full', () => {
    expect(isScopeFull(null, 0)).toBe(false);
    expect(isScopeFull(null, 99)).toBe(false);
  });

  test('a scope is full once usage reaches its limit', () => {
    expect(isScopeFull(4, 3)).toBe(false);
    expect(isScopeFull(4, 4)).toBe(true);
    expect(isScopeFull(4, 5)).toBe(true);
  });

  test('the column scope id is the board id and the status key', () => {
    expect(columnScopeId('board-1', 'doing')).toBe('board-1:doing');
  });
});

describe('evaluateRunCapacity', () => {
  test('grants admission without limits or below every limit', () => {
    expect(evaluateRunCapacity({ limits: [], usage: EMPTY_USAGE })).toEqual({ kind: 'allowed' });
    expect(
      evaluateRunCapacity({
        limits: [scope('organization', null), scope('agent', 2)],
        usage: usage({ agent: { busy: 1, queued: 0 } }),
      }),
    ).toEqual({ kind: 'allowed' });
  });

  test('reports the blocking scope, its limit and the queue position', () => {
    expect(
      evaluateRunCapacity({
        limits: [scope('organization', 5, 'Acme'), scope('agent', 2, 'Scout')],
        usage: usage({
          organization: { busy: 5, queued: 0 },
          agent: { busy: 1, queued: 0 },
        }),
      }),
    ).toEqual({
      kind: 'queued',
      scope: scope('organization', 5, 'Acme'),
      limit: 5,
      usage: 5,
      position: 1,
      reason: 'queued: 5 of 5 runs busy in organization Acme, position 1 in the waiting queue',
    });
  });

  test('position counts runs already waiting behind the blocking scope', () => {
    const decision = evaluateRunCapacity({
      limits: [scope('column', 3, 'Review')],
      usage: usage({ column: { busy: 3, queued: 2 } }),
    });
    expect(decision.kind).toBe('queued');
    if (decision.kind !== 'queued') {
      return;
    }
    expect(decision.position).toBe(3);
    expect(decision.scope.kind).toBe('column');
    expect(decision.reason).toBe(
      'queued: 3 of 3 runs busy in column Review, position 3 in the waiting queue',
    );
  });

  test('prefers the most saturated scope when several block', () => {
    const decision = evaluateRunCapacity({
      limits: [scope('organization', 10, 'Acme'), scope('board', 2, 'Delivery')],
      usage: usage({
        organization: { busy: 10, queued: 0 },
        board: { busy: 5, queued: 0 },
      }),
    });
    expect(decision.kind).toBe('queued');
    if (decision.kind !== 'queued') {
      return;
    }
    expect(decision.scope.kind).toBe('board');
  });

  test('the decision reports the binding scope limit, not a derived number', () => {
    const decision = evaluateRunCapacity({
      limits: [
        scope('organization', 10, 'Acme'),
        scope('agent', 6, 'Scout'),
        scope('board', 4, 'Delivery'),
      ],
      usage: usage({
        organization: { busy: 2, queued: 0 },
        agent: { busy: 2, queued: 0 },
        board: { busy: 4, queued: 0 },
      }),
    });
    expect(decision).toMatchObject({
      kind: 'queued',
      scope: { kind: 'board' },
      limit: 4,
      usage: 4,
    });
  });
});
