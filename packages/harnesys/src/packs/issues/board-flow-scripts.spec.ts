import { describe, expect, test } from 'bun:test';
import {
  A1,
  A2,
  boardOf,
  CODER,
  DOING,
  DONE,
  REVIEW,
  T1,
  T2,
  TODO,
} from './board-flow.fixtures.ts';
import { projectBoardFlow } from './board-flow.ts';

describe('projectBoardFlow script steps', () => {
  test('projects run_script actions with source statusKey and script_settled branches', () => {
    const script = { command: 'bun test', shell: 'bash' as const, timeoutS: 30 };
    const flow = projectBoardFlow(
      boardOf(
        [TODO, DOING, REVIEW, DONE],
        [
          {
            id: A1,
            trigger: { type: 'status_entered', statusKey: 'review' },
            conditions: [],
            guards: [],
            actions: [
              {
                type: 'run_script',
                step: 'lint',
                script,
                verdicts: ['approved'],
                phase: 'gate',
                comment: 'always',
              },
            ],
            position: 0,
            enabled: true,
          },
          {
            id: A2,
            trigger: { type: 'issue_created' },
            conditions: [],
            guards: [],
            actions: [
              {
                type: 'run_script',
                step: 'sync',
                script,
                phase: 'effect',
                comment: 'always',
              },
            ],
            position: 1,
            enabled: false,
          },
          {
            id: T1,
            trigger: {
              type: 'script_settled',
              step: 'lint',
              outcomes: ['failed', 'timeout'],
              statusKey: 'review',
              verdicts: ['rejected'],
            },
            conditions: [],
            guards: [],
            actions: [
              { type: 'set_status', statusKey: 'doing' },
              { type: 'set_status', statusKey: 'done' },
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
              noVerdict: true,
            },
            conditions: [],
            guards: [],
            actions: [{ type: 'assign', target: CODER }],
            position: 3,
            enabled: false,
          },
        ],
      ),
    );
    expect(flow.scripts).toEqual([
      {
        step: 'lint',
        ruleId: A1,
        enabled: true,
        phase: 'gate',
        command: 'bun test',
        verdicts: ['approved'],
        statusKey: 'review',
        branches: [
          {
            ruleId: T1,
            enabled: true,
            outcomes: ['failed', 'timeout'],
            verdicts: ['rejected'],
            noVerdict: false,
            fromStatusKey: 'review',
            toStatusKey: 'doing',
            assignTarget: null,
          },
          {
            ruleId: T2,
            enabled: false,
            outcomes: ['completed'],
            verdicts: null,
            noVerdict: true,
            fromStatusKey: null,
            toStatusKey: null,
            assignTarget: CODER,
          },
        ],
      },
      {
        step: 'sync',
        ruleId: A2,
        enabled: false,
        phase: 'effect',
        command: 'bun test',
        verdicts: [],
        statusKey: null,
        branches: [],
      },
    ]);
  });

  test('a board without run_script actions carries an empty scripts list', () => {
    const flow = projectBoardFlow(boardOf([TODO, DONE], []));
    expect(flow.scripts).toEqual([]);
  });
});
