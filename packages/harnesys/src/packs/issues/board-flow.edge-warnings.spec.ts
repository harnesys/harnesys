import { describe, expect, test } from 'bun:test';
import {
  A1,
  A2,
  A3,
  ALL_OUTCOMES,
  boardOf,
  DOING,
  DONE,
  executorRule,
  REVIEW,
  settleRule,
  T1,
  T2,
  T3,
  TODO,
} from './board-flow.fixtures.ts';
import { projectBoardFlow } from './board-flow.ts';

describe('projectBoardFlow edge warnings', () => {
  test('a global edge competing with a pinned edge for one outcome is ambiguous in that column', () => {
    const flow = projectBoardFlow(
      boardOf(
        [TODO, DOING, REVIEW, DONE],
        [
          executorRule(A1, 'doing', 0),
          executorRule(A2, 'review', 1),
          settleRule({
            id: T1,
            position: 2,
            statusKey: 'review',
            outcomes: ['completed'],
            actions: [{ type: 'set_status', statusKey: 'done' }],
          }),
          settleRule({
            id: T3,
            position: 3,
            outcomes: ['completed'],
            actions: [{ type: 'set_status', statusKey: 'todo' }],
          }),
        ],
      ),
    );
    const ambiguous = flow.warnings.filter((warning) => warning.kind === 'ambiguous-edge');
    expect(ambiguous).toEqual([
      {
        kind: 'ambiguous-edge',
        message: expect.stringContaining('completed'),
        statusKey: 'review',
        ruleIds: [T1, T3],
        targetStatusKeys: ['done', 'todo'],
      },
    ]);
  });

  test('two conflicting global rules report one ambiguous edge, not one per pinned source', () => {
    const flow = projectBoardFlow(
      boardOf(
        [TODO, DOING, REVIEW, DONE],
        [
          executorRule(A1, 'doing', 0),
          executorRule(A2, 'review', 1),
          settleRule({
            id: T1,
            position: 2,
            statusKey: 'review',
            outcomes: ['failed'],
            actions: [{ type: 'set_status', statusKey: 'done' }],
          }),
          settleRule({
            id: T2,
            position: 3,
            outcomes: ['completed'],
            actions: [{ type: 'set_status', statusKey: 'todo' }],
          }),
          settleRule({
            id: T3,
            position: 4,
            outcomes: ['completed'],
            actions: [{ type: 'set_status', statusKey: 'done' }],
          }),
        ],
      ),
    );
    const ambiguous = flow.warnings.filter((warning) => warning.kind === 'ambiguous-edge');
    expect(ambiguous).toEqual([
      {
        kind: 'ambiguous-edge',
        message: expect.stringContaining('completed'),
        statusKey: null,
        ruleIds: [T2, T3],
        targetStatusKeys: ['todo', 'done'],
      },
    ]);
  });

  test('a multi-target rule reports every dead target at once', () => {
    const flow = projectBoardFlow(
      boardOf(
        [TODO, DOING, DONE],
        [
          executorRule(A1, 'doing', 0),
          settleRule({
            id: T1,
            position: 1,
            statusKey: 'doing',
            outcomes: ALL_OUTCOMES,
            actions: [
              { type: 'set_status', statusKey: 'gone-a' },
              { type: 'set_status', statusKey: 'gone-b' },
            ],
          }),
        ],
      ),
    );
    const deadRef = flow.warnings.filter((warning) => warning.kind === 'dead-ref');
    expect(deadRef).toEqual([
      {
        kind: 'dead-ref',
        message: expect.stringContaining('gone-a, gone-b'),
        ruleId: T1,
        missingStatusKeys: ['gone-a', 'gone-b'],
      },
    ]);
  });

  test('an edge whose target column was removed is a dead-ref', () => {
    const flow = projectBoardFlow(
      boardOf(
        [TODO, DOING, DONE],
        [
          executorRule(A1, 'doing', 0),
          settleRule({
            id: T1,
            position: 1,
            statusKey: 'doing',
            outcomes: ALL_OUTCOMES,
            actions: [{ type: 'set_status', statusKey: 'removed-column' }],
          }),
        ],
      ),
    );
    expect(flow.warnings).toEqual([
      {
        kind: 'dead-ref',
        message: expect.stringContaining('removed-column'),
        ruleId: T1,
        missingStatusKeys: ['removed-column'],
      },
    ]);
  });

  test('an edge pinned to a removed source column is a dead-ref', () => {
    const flow = projectBoardFlow(
      boardOf(
        [TODO, DOING, DONE],
        [
          executorRule(A1, 'doing', 0),
          settleRule({
            id: T1,
            position: 1,
            statusKey: 'removed-column',
            outcomes: ALL_OUTCOMES,
            actions: [{ type: 'set_status', statusKey: 'done' }],
          }),
        ],
      ),
    );
    const deadRef = flow.warnings.find((warning) => warning.kind === 'dead-ref');
    expect(deadRef).toEqual({
      kind: 'dead-ref',
      message: expect.stringContaining('removed-column'),
      ruleId: T1,
      missingStatusKeys: ['removed-column'],
    });
  });

  test('label-exclusive branches are not ambiguous', () => {
    const labelId = '99999999-9999-4999-8999-999999999999';
    const flow = projectBoardFlow(
      boardOf(
        [TODO, REVIEW, DONE],
        [
          executorRule(A2, 'review', 0),
          settleRule({
            id: T1,
            position: 1,
            statusKey: 'review',
            outcomes: ALL_OUTCOMES,
            conditions: [{ type: 'has_label', labelId }],
            actions: [{ type: 'set_status', statusKey: 'done' }],
          }),
          settleRule({
            id: T2,
            position: 2,
            statusKey: 'review',
            outcomes: ALL_OUTCOMES,
            conditions: [{ type: 'has_not_label', labelId }],
            actions: [{ type: 'set_status', statusKey: 'todo' }],
          }),
        ],
      ),
    );
    expect(flow.warnings.filter((warning) => warning.kind === 'ambiguous-edge')).toEqual([]);
  });

  test('conflicting assign outside a started column names the owner', () => {
    const flow = projectBoardFlow(
      boardOf(
        [TODO, DOING, DONE],
        [
          executorRule(A1, 'todo', 0),
          executorRule(A2, 'todo', 1),
          executorRule(A3, 'doing', 2),
          settleRule({
            id: T1,
            position: 3,
            statusKey: 'doing',
            outcomes: ALL_OUTCOMES,
            actions: [{ type: 'set_status', statusKey: 'done' }],
          }),
        ],
      ),
    );
    const warning = flow.warnings.find((entry) => entry.kind === 'conflicting-assign');
    expect(warning).toMatchObject({
      kind: 'conflicting-assign',
      statusKey: 'todo',
      ruleIds: [A1, A2],
    });
    expect(warning?.kind === 'conflicting-assign' ? warning.message : '').toContain(
      'decides the owner',
    );
  });

  test('conflicting assign in a started column names the executor', () => {
    const flow = projectBoardFlow(
      boardOf(
        [TODO, DOING, DONE],
        [
          executorRule(A1, 'doing', 0),
          executorRule(A2, 'doing', 1),
          settleRule({
            id: T1,
            position: 2,
            statusKey: 'doing',
            outcomes: ALL_OUTCOMES,
            actions: [{ type: 'set_status', statusKey: 'done' }],
          }),
        ],
      ),
    );
    const warning = flow.warnings.find((entry) => entry.kind === 'conflicting-assign');
    expect(warning?.kind === 'conflicting-assign' ? warning.message : '').toContain(
      'decides the executor',
    );
  });
});

describe('projectBoardFlow no-verdict branches', () => {
  test('a no-verdict branch and a verdict branch are disjoint', () => {
    const flow = projectBoardFlow(
      boardOf(
        [TODO, REVIEW, DONE],
        [
          executorRule(A2, 'review', 0),
          settleRule({
            id: T1,
            position: 1,
            statusKey: 'review',
            outcomes: ALL_OUTCOMES,
            noVerdict: true,
            actions: [{ type: 'set_status', statusKey: 'todo' }],
          }),
          settleRule({
            id: T2,
            position: 2,
            statusKey: 'review',
            outcomes: ALL_OUTCOMES,
            verdicts: ['approved'],
            actions: [{ type: 'set_status', statusKey: 'done' }],
          }),
        ],
      ),
    );
    expect(flow.warnings).toEqual([]);
  });

  test('a no-verdict branch conflicts with an unfiltered edge on another target', () => {
    const flow = projectBoardFlow(
      boardOf(
        [TODO, REVIEW, DONE],
        [
          executorRule(A2, 'review', 0),
          settleRule({
            id: T1,
            position: 1,
            statusKey: 'review',
            outcomes: ALL_OUTCOMES,
            noVerdict: true,
            actions: [{ type: 'set_status', statusKey: 'todo' }],
          }),
          settleRule({
            id: T2,
            position: 2,
            statusKey: 'review',
            outcomes: ALL_OUTCOMES,
            actions: [{ type: 'set_status', statusKey: 'done' }],
          }),
        ],
      ),
    );
    expect(flow.warnings).toEqual([
      {
        kind: 'ambiguous-edge',
        message: expect.stringContaining('no-verdict edge'),
        statusKey: 'review',
        ruleIds: [T1, T2],
        targetStatusKeys: ['todo', 'done'],
      },
    ]);
  });
});
