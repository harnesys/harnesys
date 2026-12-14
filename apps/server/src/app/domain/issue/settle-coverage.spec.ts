import { describe, expect, test } from 'bun:test';
import type { BoardRuleRecord, BoardStatusRecord } from './board.ts';
import { rule } from './rule-engine.fixtures.ts';
import { settleCoverage } from './settle-coverage.ts';

const STATUSES: BoardStatusRecord[] = [
  { key: 'doing', label: 'Doing', category: 'started', order: 0, isEntry: true },
  { key: 'done', label: 'Done', category: 'finished', order: 1, isEntry: false },
];

function boardOf(rules: BoardRuleRecord[]) {
  return { rules, statuses: STATUSES };
}

describe('settleCoverage', () => {
  test('a live set_status target wins over an assign-only rule', () => {
    const coverage = settleCoverage({
      board: boardOf([
        rule({
          id: 'retry',
          trigger: { type: 'run_settled', outcomes: ['failed'] },
          actions: [{ type: 'assign', target: { kind: 'actor', actorId: 'actor-1' } }],
        }),
        rule({
          id: 'move',
          trigger: { type: 'run_settled', outcomes: ['failed'] },
          actions: [{ type: 'set_status', statusKey: 'done' }],
        }),
      ]),
      issue: { statusKey: 'doing' },
      outcome: 'failed',
    });
    expect(coverage).toEqual({ kind: 'moved', ruleIds: ['move'], missingStatusKeys: [] });
  });

  test('dead-ref collects two missing targets in first-appearance order', () => {
    const coverage = settleCoverage({
      board: boardOf([
        rule({
          id: 'gone-a',
          trigger: { type: 'run_settled', outcomes: ['failed'] },
          actions: [{ type: 'set_status', statusKey: 'gone-a' }],
        }),
        rule({
          id: 'gone-b',
          trigger: { type: 'run_settled', outcomes: ['failed'] },
          actions: [{ type: 'set_status', statusKey: 'gone-b' }],
        }),
      ]),
      issue: { statusKey: 'doing' },
      outcome: 'failed',
    });
    expect(coverage).toEqual({
      kind: 'dead-ref',
      ruleIds: ['gone-a', 'gone-b'],
      missingStatusKeys: ['gone-a', 'gone-b'],
    });
  });

  test('in-place covers retry, notify and stop rules with no set_status', () => {
    const coverage = settleCoverage({
      board: boardOf([
        rule({
          id: 'retry',
          trigger: { type: 'run_settled', outcomes: ['failed'] },
          actions: [{ type: 'assign', target: { kind: 'actor', actorId: 'actor-1' } }],
        }),
        rule({
          id: 'notify',
          trigger: { type: 'run_settled', outcomes: ['failed'] },
          actions: [{ type: 'notify', targets: [{ targetKind: 'assignee' }], text: 'ping' }],
        }),
        rule({
          id: 'stop',
          trigger: { type: 'run_settled', outcomes: ['failed'] },
          actions: [{ type: 'stop' }],
        }),
      ]),
      issue: { statusKey: 'doing' },
      outcome: 'failed',
    });
    expect(coverage).toEqual({
      kind: 'in-place',
      ruleIds: ['retry', 'notify', 'stop'],
      missingStatusKeys: [],
    });
  });

  test('a disabled rule covers nothing', () => {
    const coverage = settleCoverage({
      board: boardOf([
        rule({
          id: 'off',
          enabled: false,
          trigger: { type: 'run_settled', outcomes: ['failed'] },
          actions: [{ type: 'set_status', statusKey: 'done' }],
        }),
      ]),
      issue: { statusKey: 'doing' },
      outcome: 'failed',
    });
    expect(coverage).toEqual({ kind: 'none', ruleIds: [], missingStatusKeys: [] });
  });

  test('a verdict-filtered rule does not cover a run without a verdict', () => {
    const coverage = settleCoverage({
      board: boardOf([
        rule({
          id: 'verdict',
          trigger: { type: 'run_settled', outcomes: ['failed'], verdicts: ['approved'] },
          actions: [{ type: 'set_status', statusKey: 'done' }],
        }),
      ]),
      issue: { statusKey: 'doing' },
      outcome: 'failed',
      verdict: null,
    });
    expect(coverage).toEqual({ kind: 'none', ruleIds: [], missingStatusKeys: [] });
  });

  test('a no-verdict rule covers only a run that recorded no verdict', () => {
    const board = boardOf([
      rule({
        id: 'absence',
        trigger: { type: 'run_settled', outcomes: ['failed'], noVerdict: true },
        actions: [{ type: 'set_status', statusKey: 'done' }],
      }),
    ]);
    expect(
      settleCoverage({ board, issue: { statusKey: 'doing' }, outcome: 'failed', verdict: null }),
    ).toEqual({ kind: 'moved', ruleIds: ['absence'], missingStatusKeys: [] });
    expect(
      settleCoverage({
        board,
        issue: { statusKey: 'doing' },
        outcome: 'failed',
        verdict: 'approved',
      }),
    ).toEqual({ kind: 'none', ruleIds: [], missingStatusKeys: [] });
  });

  test('a verdict-filtered rule covers a run that recorded its verdict', () => {
    const coverage = settleCoverage({
      board: boardOf([
        rule({
          id: 'verdict',
          trigger: { type: 'run_settled', outcomes: ['failed'], verdicts: ['approved'] },
          actions: [{ type: 'set_status', statusKey: 'done' }],
        }),
      ]),
      issue: { statusKey: 'doing' },
      outcome: 'failed',
      verdict: 'approved',
    });
    expect(coverage).toEqual({ kind: 'moved', ruleIds: ['verdict'], missingStatusKeys: [] });
  });
});
