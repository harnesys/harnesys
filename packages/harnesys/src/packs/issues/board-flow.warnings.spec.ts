import { describe, expect, test } from 'bun:test';
import {
  A1,
  A2,
  A3,
  ALL_OUTCOMES,
  boardOf,
  CODER,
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

describe('projectBoardFlow warnings', () => {
  test('a global settle rule is a global edge and is warned about', () => {
    const flow = projectBoardFlow(
      boardOf(
        [TODO, DOING, DONE],
        [
          executorRule(A1, 'doing', 0),
          settleRule({
            id: T1,
            position: 1,
            outcomes: ALL_OUTCOMES,
            actions: [
              { type: 'assign', target: CODER },
              { type: 'set_status', statusKey: 'done' },
            ],
          }),
        ],
      ),
    );
    expect(flow.mode).toBe('flow');
    expect(flow.edges).toEqual([
      {
        kind: 'run_settled',
        fromStatusKey: null,
        outcomes: ALL_OUTCOMES,
        verdicts: null,
        noVerdict: false,
        toStatusKey: 'done',
        assignTarget: CODER,
        conditions: [],
        ruleId: T1,
        enabled: true,
        retry: false,
      },
    ]);
    expect(flow.warnings).toEqual([
      {
        kind: 'global-edge',
        message: expect.stringContaining('global'),
        ruleId: T1,
        toStatusKey: 'done',
      },
    ]);
  });

  test('one rule with two set_status targets is ambiguous', () => {
    const flow = projectBoardFlow(
      boardOf(
        [TODO, DOING, REVIEW, DONE],
        [
          executorRule(A1, 'doing', 0),
          executorRule(A2, 'review', 1),
          settleRule({
            id: T2,
            position: 2,
            statusKey: 'review',
            outcomes: ALL_OUTCOMES,
            actions: [{ type: 'set_status', statusKey: 'done' }],
          }),
          settleRule({
            id: T1,
            position: 3,
            statusKey: 'doing',
            outcomes: ALL_OUTCOMES,
            actions: [
              { type: 'set_status', statusKey: 'review' },
              { type: 'set_status', statusKey: 'done' },
            ],
          }),
        ],
      ),
    );
    expect(flow.mode).toBe('flow');
    expect(flow.warnings).toEqual([
      {
        kind: 'ambiguous-edge',
        message: expect.stringContaining('keep one set_status per rule'),
        statusKey: 'doing',
        ruleIds: [T1],
        targetStatusKeys: ['review', 'done'],
      },
    ]);
  });

  test('two rules mapping one source and outcome to different targets are ambiguous', () => {
    const flow = projectBoardFlow(
      boardOf(
        [TODO, DOING, REVIEW, DONE],
        [
          executorRule(A1, 'doing', 0),
          executorRule(A2, 'review', 1),
          settleRule({
            id: T2,
            position: 2,
            statusKey: 'review',
            outcomes: ALL_OUTCOMES,
            actions: [{ type: 'set_status', statusKey: 'done' }],
          }),
          settleRule({
            id: T1,
            position: 3,
            statusKey: 'doing',
            outcomes: ['completed'],
            actions: [{ type: 'set_status', statusKey: 'review' }],
          }),
          settleRule({
            id: T3,
            position: 4,
            statusKey: 'doing',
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
        statusKey: 'doing',
        ruleIds: [T1, T3],
        targetStatusKeys: ['review', 'done'],
      },
    ]);
    expect(
      flow.warnings.some(
        (warning) => warning.kind === 'missing-outcome' && warning.statusKey === 'doing',
      ),
    ).toBe(true);
  });

  test('disjoint verdict branches are not ambiguous', () => {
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
            verdicts: ['approved'],
            actions: [{ type: 'set_status', statusKey: 'done' }],
          }),
          settleRule({
            id: T2,
            position: 2,
            statusKey: 'review',
            outcomes: ALL_OUTCOMES,
            verdicts: ['rejected'],
            actions: [{ type: 'set_status', statusKey: 'todo' }],
          }),
        ],
      ),
    );
    expect(flow.warnings).toEqual([]);
  });

  test('overlapping verdict filters on one source and outcome are ambiguous', () => {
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
            verdicts: ['approved'],
            actions: [{ type: 'set_status', statusKey: 'done' }],
          }),
          settleRule({
            id: T2,
            position: 2,
            statusKey: 'review',
            outcomes: ALL_OUTCOMES,
            verdicts: ['approved', 'rejected'],
            actions: [{ type: 'set_status', statusKey: 'todo' }],
          }),
        ],
      ),
    );
    expect(flow.warnings).toEqual([
      {
        kind: 'ambiguous-edge',
        message: expect.stringContaining('completed'),
        statusKey: 'review',
        ruleIds: [T1, T2],
        targetStatusKeys: ['done', 'todo'],
      },
    ]);
  });

  test('missing-outcome lists the outcomes no settle edge covers', () => {
    const flow = projectBoardFlow(
      boardOf(
        [TODO, DOING, DONE],
        [
          executorRule(A1, 'doing', 0),
          settleRule({
            id: T1,
            position: 1,
            statusKey: 'doing',
            outcomes: ['completed'],
            actions: [{ type: 'set_status', statusKey: 'done' }],
          }),
        ],
      ),
    );
    expect(flow.warnings).toEqual([
      {
        kind: 'missing-outcome',
        message: expect.stringContaining('failed, budget-exhausted, cancelled'),
        statusKey: 'doing',
        missingOutcomes: ['failed', 'budget-exhausted', 'cancelled'],
      },
    ]);
  });

  test('a started column with an executor and no settle edge is a dead end', () => {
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
            outcomes: ALL_OUTCOMES,
            actions: [{ type: 'set_status', statusKey: 'done' }],
          }),
        ],
      ),
    );
    expect(flow.mode).toBe('flow');
    expect(flow.warnings).toEqual([
      {
        kind: 'dead-end',
        message: expect.stringContaining('doing'),
        statusKey: 'doing',
      },
    ]);
  });

  test('a started column without an assign rule is missing an executor, not a dead end', () => {
    const flow = projectBoardFlow(
      boardOf(
        [TODO, DOING, REVIEW, DONE],
        [
          executorRule(A2, 'review', 0),
          settleRule({
            id: T1,
            position: 1,
            statusKey: 'review',
            outcomes: ALL_OUTCOMES,
            actions: [{ type: 'set_status', statusKey: 'done' }],
          }),
        ],
      ),
    );
    expect(flow.mode).toBe('flow');
    expect(flow.warnings).toEqual([
      {
        kind: 'missing-executor',
        message:
          'started column doing has no assign rule; a card moved here will not start a run — add a status_entered assign rule',
        statusKey: 'doing',
      },
    ]);
  });

  test('conflicting-assign lists only unconditional assign rules', () => {
    const flow = projectBoardFlow(
      boardOf(
        [TODO, DOING, DONE],
        [
          executorRule(A1, 'doing', 0),
          executorRule(A2, 'doing', 1),
          executorRule(A3, 'doing', 2, [{ type: 'has_priority', priority: 1 }]),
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
    expect(flow.mode).toBe('flow');
    expect(flow.warnings).toEqual([
      {
        kind: 'conflicting-assign',
        message: expect.stringContaining('unconditional'),
        statusKey: 'doing',
        ruleIds: [A1, A2],
      },
    ]);
    expect(flow.nodes[1]?.assignTarget).toEqual(CODER);
  });
});
