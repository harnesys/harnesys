import { describe, expect, test } from 'bun:test';
import {
  A1,
  A2,
  ALL_OUTCOMES,
  boardOf,
  DOING,
  DONE,
  executorRule,
  settleRule,
  T1,
  T2,
  TODO,
} from './board-flow.fixtures.ts';
import { projectBoardFlow } from './board-flow.ts';

const WORKFLOW_ID = '99999999-9999-4999-8999-999999999999';

function workflowAction(step: string, phase: 'gate' | 'effect' = 'gate') {
  return {
    type: 'run_workflow' as const,
    step,
    workflowId: WORKFLOW_ID,
    workflowVersion: 2,
    args: { strict: true },
    verdicts: ['pass', 'reject'],
    phase,
    comment: 'always' as const,
  };
}

describe('projectBoardFlow workflow steps', () => {
  test('projects run_workflow actions with source statusKey and workflow_settled branches', () => {
    const flow = projectBoardFlow(
      boardOf(
        [TODO, DOING, DONE],
        [
          {
            id: A1,
            trigger: { type: 'status_entered', statusKey: 'doing' },
            conditions: [],
            guards: [],
            actions: [workflowAction('audit')],
            position: 0,
            enabled: true,
          },
          {
            id: A2,
            trigger: { type: 'issue_created' },
            conditions: [],
            guards: [],
            actions: [workflowAction('sync', 'effect')],
            position: 1,
            enabled: false,
          },
          {
            id: T1,
            trigger: {
              type: 'workflow_settled',
              step: 'audit',
              outcomes: ['completed'],
              statusKey: 'doing',
              verdicts: ['pass'],
            },
            conditions: [],
            guards: [],
            actions: [{ type: 'set_status', statusKey: 'done' }],
            position: 2,
            enabled: true,
          },
          {
            id: T2,
            trigger: {
              type: 'workflow_settled',
              step: 'audit',
              outcomes: ['failed', 'timeout'],
              statusKey: 'doing',
              noVerdict: true,
            },
            conditions: [],
            guards: [],
            actions: [{ type: 'set_status', statusKey: 'doing' }],
            position: 3,
            enabled: true,
          },
        ],
      ),
    );
    expect(flow.workflows).toEqual([
      {
        step: 'audit',
        ruleId: A1,
        enabled: true,
        phase: 'gate',
        workflowId: WORKFLOW_ID,
        workflowVersion: 2,
        verdicts: ['pass', 'reject'],
        statusKey: 'doing',
        branches: [
          {
            ruleId: T1,
            enabled: true,
            outcomes: ['completed'],
            verdicts: ['pass'],
            noVerdict: false,
            fromStatusKey: 'doing',
            toStatusKey: 'done',
            assignTarget: null,
          },
          {
            ruleId: T2,
            enabled: true,
            outcomes: ['failed', 'timeout'],
            verdicts: null,
            noVerdict: true,
            fromStatusKey: 'doing',
            toStatusKey: 'doing',
            assignTarget: null,
          },
        ],
      },
      {
        step: 'sync',
        ruleId: A2,
        enabled: false,
        phase: 'effect',
        workflowId: WORKFLOW_ID,
        workflowVersion: 2,
        verdicts: ['pass', 'reject'],
        statusKey: null,
        branches: [],
      },
    ]);
  });

  test('old boards without workflow constructs get no workflow warnings and no workflow steps', () => {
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
            actions: [{ type: 'set_status', statusKey: 'done' }],
          }),
        ],
      ),
    );
    expect(flow.workflows).toEqual([]);
    expect(flow.warnings).toEqual([]);
  });

  test('workflow warnings only cover new constructs', () => {
    const deadRef = projectBoardFlow(
      boardOf(
        [TODO, DONE],
        [
          {
            id: T2,
            trigger: { type: 'workflow_settled', step: 'audit', outcomes: ['failed'] },
            conditions: [],
            guards: [],
            actions: [{ type: 'set_status', statusKey: 'done' }],
            position: 0,
            enabled: true,
          },
        ],
      ),
    );
    expect(deadRef.warnings).toEqual([
      {
        kind: 'workflow-dead-ref',
        message: expect.stringContaining('audit'),
        ruleId: T2,
        step: 'audit',
        workflowId: '00000000-0000-4000-8000-000000000000',
      },
    ]);

    const duplicate = projectBoardFlow(
      boardOf(
        [TODO, DONE],
        [
          {
            id: A1,
            trigger: { type: 'issue_created' },
            conditions: [],
            guards: [],
            actions: [workflowAction('audit')],
            position: 0,
            enabled: true,
          },
          {
            id: A2,
            trigger: { type: 'issue_created' },
            conditions: [],
            guards: [],
            actions: [workflowAction('audit')],
            position: 1,
            enabled: true,
          },
          {
            id: T1,
            trigger: { type: 'workflow_settled', step: 'audit', outcomes: ['completed'] },
            conditions: [],
            guards: [],
            actions: [{ type: 'set_status', statusKey: 'done' }],
            position: 2,
            enabled: true,
          },
        ],
      ),
    );
    expect(duplicate.warnings.map((warning) => warning.kind)).toEqual([
      'workflow-duplicate-step',
    ]);

    const missingBranch = projectBoardFlow(
      boardOf(
        [TODO, DONE],
        [
          {
            id: A1,
            trigger: { type: 'issue_created' },
            conditions: [],
            guards: [],
            actions: [workflowAction('audit')],
            position: 0,
            enabled: true,
          },
        ],
      ),
    );
    expect(missingBranch.warnings).toEqual([
      {
        kind: 'workflow-missing-branch',
        message: expect.stringContaining('audit'),
        ruleId: A1,
        step: 'audit',
      },
    ]);
  });
});
