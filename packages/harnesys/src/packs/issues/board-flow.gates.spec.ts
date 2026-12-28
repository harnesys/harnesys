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
  T2,
  TODO,
} from './board-flow.fixtures.ts';
import { projectBoardFlow } from './board-flow.ts';

describe('projectBoardFlow gate columns', () => {
  test('a script gate column is an executor and carries no run warning', () => {
    const flow = projectBoardFlow(
      boardOf(
        [TODO, DOING, REVIEW, DONE],
        [
          executorRule(A1, 'doing', 0),
          settleRule({
            id: T1,
            position: 1,
            statusKey: 'doing',
            outcomes: ALL_OUTCOMES,
            actions: [{ type: 'set_status', statusKey: 'done' }],
          }),
          {
            id: A2,
            trigger: { type: 'status_entered', statusKey: 'review' },
            conditions: [],
            guards: [],
            actions: [
              {
                type: 'run_script',
                step: 'lint',
                script: { command: 'bun test', shell: 'bash', timeoutS: 30 },
                phase: 'gate',
                comment: 'always',
              },
            ],
            position: 2,
            enabled: true,
          },
          {
            id: T2,
            trigger: {
              type: 'script_settled',
              step: 'lint',
              outcomes: ['completed'],
            },
            conditions: [],
            guards: [],
            actions: [{ type: 'set_status', statusKey: 'done' }],
            position: 3,
            enabled: true,
          },
        ],
      ),
    );
    const review = flow.nodes.find((node) => node.statusKey === 'review');
    expect(review?.assignTarget).toBeNull();
    expect(review?.gates).toEqual([{ kind: 'script', step: 'lint', ruleId: A2 }]);
    expect(flow.mode).toBe('flow');
    expect(flow.warnings).toEqual([]);
  });

  test('a workflow gate column with an assign still carries no dead-end warning', () => {
    const workflowId = '99999999-9999-4999-8999-999999999999';
    const flow = projectBoardFlow(
      boardOf(
        [TODO, DOING, REVIEW, DONE],
        [
          executorRule(A1, 'doing', 0),
          settleRule({
            id: T1,
            position: 1,
            statusKey: 'doing',
            outcomes: ALL_OUTCOMES,
            actions: [{ type: 'set_status', statusKey: 'done' }],
          }),
          {
            id: A2,
            trigger: { type: 'status_entered', statusKey: 'review' },
            conditions: [],
            guards: [],
            actions: [
              { type: 'assign', target: CODER },
              {
                type: 'run_workflow',
                step: 'audit',
                workflowId,
                workflowVersion: 1,
                phase: 'gate',
                comment: 'always',
              },
            ],
            position: 2,
            enabled: true,
          },
          {
            id: T2,
            trigger: {
              type: 'workflow_settled',
              step: 'audit',
              outcomes: ['completed'],
            },
            conditions: [],
            guards: [],
            actions: [{ type: 'set_status', statusKey: 'done' }],
            position: 3,
            enabled: true,
          },
        ],
      ),
    );
    const review = flow.nodes.find((node) => node.statusKey === 'review');
    expect(review?.assignTarget).toEqual(CODER);
    expect(review?.gates).toEqual([{ kind: 'workflow', step: 'audit', ruleId: A2 }]);
    expect(flow.warnings).toEqual([]);
  });
});
