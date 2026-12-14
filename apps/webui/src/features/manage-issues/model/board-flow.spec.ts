import { describe, expect, test } from 'bun:test';
import type { BoardFlowEdge, BoardFlowWarning } from '@harnesys/contracts';
import { edgeKey, edgeLabel, warningTouchesRule, warningTouchesStatus } from './board-flow';

function edge(patch: Partial<BoardFlowEdge> = {}): BoardFlowEdge {
  return {
    kind: 'run_settled',
    fromStatusKey: 'review',
    outcomes: ['completed', 'budget-exhausted'],
    verdicts: ['rejected'],
    noVerdict: false,
    toStatusKey: 'write',
    assignTarget: null,
    conditions: [],
    ruleId: 'rule-1',
    enabled: true,
    retry: false,
    ...patch,
  };
}

describe('board flow edge descriptions', () => {
  test('a verdict edge with an attempts bound names outcomes, verdict and bound', () => {
    const label = edgeLabel(
      edge({ conditions: [{ type: 'attempts', scope: 'status', op: 'lt', value: 3 }] }),
    );
    expect(label).toBe('completed, budget · rejected · attempts(status) < 3');
  });

  test('a no-verdict retry edge is labelled as retry in place', () => {
    const label = edgeLabel(
      edge({
        toStatusKey: null,
        retry: true,
        verdicts: null,
        noVerdict: true,
        outcomes: ['completed'],
      }),
    );
    expect(label).toBe('completed · no verdict · retry in place');
  });

  test('a disabled global edge carries the off marker and the retry key', () => {
    const disabled = edge({ fromStatusKey: null, enabled: false, toStatusKey: null, retry: true });
    expect(edgeKey(disabled)).toBe('rule-1:retry');
    expect(edgeLabel(disabled)).toContain('off');
  });
});

describe('board flow warning ownership', () => {
  test('rule and status warnings are matched by their ids', () => {
    const missing = {
      kind: 'missing-outcome',
      message: 'x',
      statusKey: 'write',
      missingOutcomes: ['failed'],
    } satisfies BoardFlowWarning;
    const cycle = {
      kind: 'unbounded-cycle',
      message: 'y',
      statusKeys: ['write', 'review'],
      ruleIds: ['rule-2'],
    } satisfies BoardFlowWarning;
    expect(warningTouchesStatus(missing, 'write')).toBe(true);
    expect(warningTouchesStatus(missing, 'review')).toBe(false);
    expect(warningTouchesStatus(cycle, 'review')).toBe(true);
    expect(warningTouchesRule(cycle, 'rule-2')).toBe(true);
    expect(warningTouchesRule(cycle, 'rule-1')).toBe(false);
  });
});
