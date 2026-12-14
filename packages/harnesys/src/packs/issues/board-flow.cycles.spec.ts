import { describe, expect, test } from 'bun:test';
import {
  A1,
  A2,
  A3,
  boardOf,
  DOING,
  DONE,
  executorRule,
  REVIEW,
  settleRule,
  T1,
  T2,
  T3,
  T4,
  T5,
  TODO,
  TRIAGE,
} from './board-flow.fixtures.ts';
import { projectBoardFlow } from './board-flow.ts';

describe('projectBoardFlow cycles', () => {
  test('a settle cycle with no attempt-bounded exit is an unbounded cycle', () => {
    const flow = projectBoardFlow(
      boardOf(
        [TODO, DOING, REVIEW, DONE, TRIAGE],
        [
          executorRule(A1, 'doing', 0),
          executorRule(A2, 'review', 1),
          executorRule(A3, 'triage', 2),
          settleRule({
            id: T1,
            position: 3,
            statusKey: 'doing',
            outcomes: ['completed'],
            actions: [{ type: 'set_status', statusKey: 'review' }],
          }),
          settleRule({
            id: T2,
            position: 4,
            statusKey: 'review',
            outcomes: ['completed'],
            verdicts: ['rejected'],
            actions: [{ type: 'set_status', statusKey: 'doing' }],
          }),
          settleRule({
            id: T3,
            position: 5,
            statusKey: 'review',
            outcomes: ['completed'],
            verdicts: ['approved'],
            actions: [{ type: 'set_status', statusKey: 'done' }],
          }),
          settleRule({
            id: T4,
            position: 6,
            statusKey: 'review',
            outcomes: ['completed'],
            noVerdict: true,
            actions: [{ type: 'set_status', statusKey: 'triage' }],
          }),
        ],
      ),
    );
    expect(flow.warnings.filter((warning) => warning.kind === 'unbounded-cycle')).toEqual([
      {
        kind: 'unbounded-cycle',
        message: expect.stringContaining('cycle doing → review'),
        statusKeys: ['doing', 'review'],
        ruleIds: [T1, T2],
      },
    ]);
  });

  test('a cycle whose exit is bounded by attempts is not warned about', () => {
    const flow = projectBoardFlow(
      boardOf(
        [TODO, DOING, REVIEW, DONE, TRIAGE],
        [
          executorRule(A1, 'doing', 0),
          executorRule(A2, 'review', 1),
          executorRule(A3, 'triage', 2),
          settleRule({
            id: T1,
            position: 3,
            statusKey: 'doing',
            outcomes: ['completed'],
            actions: [{ type: 'set_status', statusKey: 'review' }],
          }),
          settleRule({
            id: T2,
            position: 4,
            statusKey: 'review',
            outcomes: ['completed'],
            verdicts: ['rejected'],
            conditions: [{ type: 'attempts', scope: 'status', op: 'lt', value: 3 }],
            actions: [{ type: 'set_status', statusKey: 'doing' }],
          }),
          settleRule({
            id: T5,
            position: 5,
            statusKey: 'review',
            outcomes: ['completed'],
            verdicts: ['rejected'],
            conditions: [{ type: 'attempts', scope: 'status', op: 'gte', value: 3 }],
            actions: [{ type: 'set_status', statusKey: 'triage' }],
          }),
          settleRule({
            id: T3,
            position: 6,
            statusKey: 'review',
            outcomes: ['completed'],
            verdicts: ['approved'],
            actions: [{ type: 'set_status', statusKey: 'done' }],
          }),
        ],
      ),
    );
    expect(flow.warnings.filter((warning) => warning.kind === 'unbounded-cycle')).toEqual([]);
    expect(flow.warnings.filter((warning) => warning.kind === 'ambiguous-edge')).toEqual([]);
  });
});
