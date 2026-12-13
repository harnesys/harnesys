import { describe, expect, test } from 'bun:test';
import {
  A1,
  A2,
  ALL_OUTCOMES,
  boardOf,
  CODER,
  DOING,
  DONE,
  executorRule,
  REVIEW,
  settleRule,
  T1,
  T3,
  TODO,
} from './board-flow.fixtures.ts';
import { projectBoardFlow } from './board-flow.ts';

describe('projectBoardFlow nodes and edges', () => {
  test('a manual board declares no transition and carries no warnings', () => {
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
            actions: [{ type: 'assign', target: CODER }],
          }),
        ],
      ),
    );
    expect(flow.mode).toBe('manual');
    expect(flow.warnings).toEqual([]);
    expect(flow.nodes).toEqual([
      {
        statusKey: 'todo',
        label: 'TODO',
        category: 'backlog',
        entry: true,
        maxRunsPerStatus: null,
        maxConcurrentRuns: null,
        assignTarget: null,
      },
      {
        statusKey: 'doing',
        label: 'DOING',
        category: 'started',
        entry: false,
        maxRunsPerStatus: null,
        maxConcurrentRuns: null,
        assignTarget: CODER,
      },
      {
        statusKey: 'done',
        label: 'DONE',
        category: 'finished',
        entry: false,
        maxRunsPerStatus: null,
        maxConcurrentRuns: null,
        assignTarget: null,
      },
    ]);
    expect(flow.edges).toEqual([
      {
        kind: 'run_settled',
        fromStatusKey: 'doing',
        outcomes: ALL_OUTCOMES,
        verdicts: null,
        toStatusKey: null,
        assignTarget: CODER,
        conditions: [],
        ruleId: T1,
        enabled: true,
        retry: true,
      },
    ]);
  });

  test('a flow board projects a settle edge with its outcomes, target and executor', () => {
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
              { type: 'assign', target: CODER },
              { type: 'set_status', statusKey: 'done' },
            ],
          }),
        ],
      ),
    );
    expect(flow.mode).toBe('flow');
    expect(flow.warnings).toEqual([]);
    expect(flow.edges).toEqual([
      {
        kind: 'run_settled',
        fromStatusKey: 'doing',
        outcomes: ALL_OUTCOMES,
        verdicts: null,
        toStatusKey: 'done',
        assignTarget: CODER,
        conditions: [],
        ruleId: T1,
        enabled: true,
        retry: false,
      },
    ]);
  });

  test('a verdict-filtered settle edge carries its verdicts and adds no warning', () => {
    const flow = projectBoardFlow(
      boardOf(
        [TODO, REVIEW, DONE],
        [
          executorRule(A1, 'review', 0),
          settleRule({
            id: T1,
            position: 1,
            statusKey: 'review',
            outcomes: ALL_OUTCOMES,
            verdicts: ['approved', 'rejected'],
            actions: [{ type: 'set_status', statusKey: 'done' }],
          }),
        ],
      ),
    );
    expect(flow.mode).toBe('flow');
    expect(flow.warnings).toEqual([]);
    expect(flow.edges).toEqual([
      {
        kind: 'run_settled',
        fromStatusKey: 'review',
        outcomes: ALL_OUTCOMES,
        verdicts: ['approved', 'rejected'],
        toStatusKey: 'done',
        assignTarget: null,
        conditions: [],
        ruleId: T1,
        enabled: true,
        retry: false,
      },
    ]);
  });

  test('a disabled settle rule is listed but drives neither the mode nor the warnings', () => {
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
            enabled: false,
            actions: [{ type: 'set_status', statusKey: 'done' }],
          }),
        ],
      ),
    );
    expect(flow.mode).toBe('manual');
    expect(flow.warnings).toEqual([]);
    expect(flow.edges.map((edge) => edge.enabled)).toEqual([false]);
  });

  test('a global retry rule re-runs the card in place from any column', () => {
    const flow = projectBoardFlow(
      boardOf(
        [TODO, REVIEW, DONE],
        [
          executorRule(A1, 'review', 0),
          settleRule({
            id: T3,
            position: 1,
            outcomes: ALL_OUTCOMES,
            actions: [{ type: 'assign', target: CODER }],
          }),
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
    expect(
      flow.edges.map((edge) => [edge.ruleId, edge.fromStatusKey, edge.toStatusKey, edge.retry]),
    ).toEqual([
      [T3, null, null, true],
      [T1, 'review', 'done', false],
    ]);
    expect(flow.warnings.map((warning) => warning.kind)).toEqual(['global-edge']);
  });

  test('a fully declared loop is not warned about', () => {
    const flow = projectBoardFlow(
      boardOf(
        [TODO, DOING, REVIEW, DONE],
        [
          executorRule(A1, 'doing', 0),
          executorRule(A2, 'review', 1),
          settleRule({
            id: T1,
            position: 2,
            statusKey: 'doing',
            outcomes: ALL_OUTCOMES,
            actions: [{ type: 'set_status', statusKey: 'review' }],
          }),
          settleRule({
            id: T3,
            position: 3,
            statusKey: 'review',
            outcomes: ALL_OUTCOMES,
            actions: [{ type: 'set_status', statusKey: 'doing' }],
          }),
        ],
      ),
    );
    expect(flow.mode).toBe('flow');
    expect(flow.warnings).toEqual([]);
  });

  test('carries the board and column concurrency limits', () => {
    const flow = projectBoardFlow({
      ...boardOf([TODO, { ...DOING, maxConcurrentRuns: 1 }, DONE], []),
      maxConcurrentRuns: 3,
    });
    expect(flow.maxConcurrentRuns).toBe(3);
    expect(flow.nodes.map((node) => [node.statusKey, node.maxConcurrentRuns])).toEqual([
      ['todo', null],
      ['doing', 1],
      ['done', null],
    ]);
  });
});
