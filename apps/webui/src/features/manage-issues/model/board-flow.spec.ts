import { describe, expect, test } from 'bun:test';
import type { BoardFlowEdge, BoardFlowScript, BoardFlowWarning } from '@harnesys/contracts';
import {
  edgeKey,
  edgeLabel,
  scriptTouchesRule,
  scriptTouchesStatus,
  warningRuleIds,
  warningStatusKeys,
  warningTouchesRule,
  warningTouchesStatus,
} from './board-flow';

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

  test('script warnings map to their rule ids and have no status owner', () => {
    const deadRef = {
      kind: 'script-dead-ref',
      message: 'x',
      ruleId: 'rule-3',
      step: 'check',
    } satisfies BoardFlowWarning;
    const duplicate = {
      kind: 'script-duplicate-step',
      message: 'y',
      step: 'check',
      ruleIds: ['rule-1', 'rule-2'],
    } satisfies BoardFlowWarning;
    expect(warningTouchesRule(deadRef, 'rule-3')).toBe(true);
    expect(warningTouchesRule(deadRef, 'rule-1')).toBe(false);
    expect(warningRuleIds(deadRef)).toEqual(['rule-3']);
    expect(warningTouchesRule(duplicate, 'rule-1')).toBe(true);
    expect(warningTouchesRule(duplicate, 'rule-2')).toBe(true);
    expect(warningTouchesRule(duplicate, 'rule-3')).toBe(false);
    expect(warningRuleIds(duplicate)).toEqual(['rule-1', 'rule-2']);
    expect(warningTouchesStatus(deadRef, 'write')).toBe(false);
    expect(warningStatusKeys(duplicate)).toEqual([]);
  });
});

describe('board flow script ownership', () => {
  const script: BoardFlowScript = {
    step: 'check',
    ruleId: 'rule-script',
    enabled: true,
    phase: 'gate',
    command: 'echo \'{"verdict":"pass"}\'',
    verdicts: ['pass'],
    statusKey: 'review',
    branches: [
      {
        ruleId: 'rule-branch',
        enabled: true,
        outcomes: ['failed', 'timeout'],
        verdicts: null,
        noVerdict: true,
        fromStatusKey: 'review',
        toStatusKey: 'write',
        assignTarget: null,
      },
    ],
  };

  test('script steps touch their own status, branch statuses and rule ids', () => {
    expect(scriptTouchesStatus(script, 'review')).toBe(true);
    expect(scriptTouchesStatus(script, 'write')).toBe(true);
    expect(scriptTouchesStatus(script, 'done')).toBe(false);
    expect(scriptTouchesRule(script, 'rule-script')).toBe(true);
    expect(scriptTouchesRule(script, 'rule-branch')).toBe(true);
    expect(scriptTouchesRule(script, 'rule-other')).toBe(false);
  });
});
