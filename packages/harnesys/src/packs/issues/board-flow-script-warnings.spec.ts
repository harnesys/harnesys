import { describe, expect, test } from 'bun:test';
import {
  A1,
  A2,
  A3,
  ALL_OUTCOMES,
  boardOf,
  DOING,
  DONE,
  scriptSettledRule,
  settleRule,
  T1,
  T2,
  T3,
  TODO,
} from './board-flow.fixtures.ts';
import { projectBoardFlow } from './board-flow.ts';

describe('projectBoardFlow script warnings', () => {
  test('a flow board warns when a script_settled rule has no run_script step', () => {
    const flow = projectBoardFlow(
      boardOf(
        [TODO, DONE],
        [
          settleRule({
            id: T1,
            position: 0,
            statusKey: 'todo',
            outcomes: ALL_OUTCOMES,
            actions: [{ type: 'set_status', statusKey: 'done' }],
          }),
          scriptSettledRule({
            id: T2,
            position: 1,
            step: 'lint',
            outcomes: ['failed'],
            actions: [{ type: 'set_status', statusKey: 'todo' }],
          }),
          scriptSettledRule({
            id: T3,
            position: 2,
            step: 'lint',
            outcomes: ['failed'],
            actions: [{ type: 'set_status', statusKey: 'todo' }],
            enabled: false,
          }),
        ],
      ),
    );
    expect(flow.mode).toBe('flow');
    expect(flow.warnings).toEqual([
      {
        kind: 'script-dead-ref',
        message: expect.stringContaining('lint'),
        ruleId: T2,
        step: 'lint',
      },
    ]);
  });

  test('a flow board warns when two enabled rules run the same script step', () => {
    const script = { command: 'bun test', shell: 'bash' as const, timeoutS: 30 };
    const flow = projectBoardFlow(
      boardOf(
        [TODO, DONE],
        [
          settleRule({
            id: T1,
            position: 0,
            statusKey: 'todo',
            outcomes: ALL_OUTCOMES,
            actions: [{ type: 'set_status', statusKey: 'done' }],
          }),
          {
            id: A1,
            trigger: { type: 'status_entered', statusKey: 'todo' },
            conditions: [],
            guards: [],
            actions: [
              {
                type: 'run_script',
                step: 'lint',
                script,
                phase: 'gate',
                comment: 'always',
              },
            ],
            position: 1,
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
                step: 'lint',
                script,
                phase: 'gate',
                comment: 'always',
              },
            ],
            position: 2,
            enabled: true,
          },
          {
            id: A3,
            trigger: { type: 'issue_created' },
            conditions: [],
            guards: [],
            actions: [
              {
                type: 'run_script',
                step: 'lint',
                script,
                phase: 'gate',
                comment: 'always',
              },
            ],
            position: 3,
            enabled: false,
          },
          scriptSettledRule({
            id: T2,
            position: 4,
            step: 'lint',
            outcomes: ['completed'],
            actions: [{ type: 'set_status', statusKey: 'done' }],
          }),
        ],
      ),
    );
    expect(flow.mode).toBe('flow');
    expect(flow.warnings).toEqual([
      {
        kind: 'script-duplicate-step',
        message: expect.stringContaining('lint'),
        step: 'lint',
        ruleIds: [A1, A2],
      },
    ]);
  });

  test('script warnings are emitted on a manual board too', () => {
    const flow = projectBoardFlow(
      boardOf(
        [TODO, DOING, DONE],
        [
          scriptSettledRule({
            id: T2,
            position: 0,
            step: 'lint',
            outcomes: ['completed'],
            actions: [{ type: 'set_status', statusKey: 'done' }],
          }),
        ],
      ),
    );
    expect(flow.mode).toBe('manual');
    expect(flow.warnings).toEqual([
      {
        kind: 'script-dead-ref',
        message: expect.stringContaining('lint'),
        ruleId: T2,
        step: 'lint',
      },
    ]);
    expect(flow.scripts).toEqual([]);
  });

  test('duplicate script steps are reported on a manual board without settle edges', () => {
    const script = { command: 'bun test', shell: 'bash' as const, timeoutS: 30 };
    const flow = projectBoardFlow(
      boardOf(
        [TODO, DOING, DONE],
        [
          {
            id: A1,
            name: 'Gate A',
            enabled: true,
            position: 0,
            trigger: { type: 'status_entered', statusKey: 'todo' },
            conditions: [],
            guards: [],
            actions: [
              { type: 'run_script', step: 'lint', script, phase: 'gate', comment: 'always' },
            ],
          },
          {
            id: A2,
            name: 'Gate B',
            enabled: true,
            position: 1,
            trigger: { type: 'status_entered', statusKey: 'doing' },
            conditions: [],
            guards: [],
            actions: [
              { type: 'run_script', step: 'lint', script, phase: 'gate', comment: 'always' },
            ],
          },
        ],
      ),
    );
    expect(flow.mode).toBe('manual');
    expect(flow.warnings).toEqual([
      {
        kind: 'script-duplicate-step',
        message: expect.stringContaining('lint'),
        step: 'lint',
        ruleIds: [A1, A2],
      },
      {
        kind: 'script-missing-branch',
        message: expect.stringContaining('lint'),
        ruleId: A1,
        step: 'lint',
      },
      {
        kind: 'script-missing-branch',
        message: expect.stringContaining('lint'),
        ruleId: A2,
        step: 'lint',
      },
    ]);
  });

  test('a gate step without script_settled branches warns, an effect or branched gate does not', () => {
    const script = { command: 'true', shell: 'bash' as const, timeoutS: 5 };
    const flow = projectBoardFlow(
      boardOf(
        [TODO, DONE],
        [
          {
            id: A1,
            name: 'Gate without branches',
            enabled: true,
            position: 0,
            trigger: { type: 'status_entered', statusKey: 'todo' },
            conditions: [],
            guards: [],
            actions: [
              { type: 'run_script', step: 'gate_only', script, phase: 'gate', comment: 'always' },
              {
                type: 'run_script',
                step: 'side_effect',
                script,
                phase: 'effect',
                comment: 'never',
              },
            ],
          },
          {
            id: A2,
            name: 'Gate with branch',
            enabled: true,
            position: 1,
            trigger: { type: 'status_entered', statusKey: 'todo' },
            conditions: [],
            guards: [],
            actions: [
              { type: 'run_script', step: 'covered', script, phase: 'gate', comment: 'always' },
            ],
          },
          scriptSettledRule({
            id: T2,
            position: 2,
            step: 'covered',
            outcomes: ['failed', 'timeout'],
            actions: [{ type: 'set_status', statusKey: 'todo' }],
          }),
        ],
      ),
    );
    expect(flow.warnings).toEqual([
      {
        kind: 'script-missing-branch',
        message: expect.stringContaining('gate_only'),
        ruleId: A1,
        step: 'gate_only',
      },
    ]);
  });
});
