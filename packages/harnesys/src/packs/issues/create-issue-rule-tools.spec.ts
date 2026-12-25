import { describe, expect, test } from 'bun:test';
import {
  type BoardRule,
  BoardRuleSchema,
  type BoardStatus,
  RunScriptActionSchema,
  ScriptSettledTriggerSchema,
} from '@harnesys/contracts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  BoardRuleInput,
  IssueBoardRecord,
  IssueTrackerPort,
} from '../../ports/issue-tracker.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
import { A1, boardOf, DOING, DONE, executorRule, TODO } from './board-flow.fixtures.ts';
import { createIssueRuleTools } from './create-issue-rule-tools.ts';

const scope: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  hostId: 'host-1',
  sourceIds: [],
  threadId: 'thread-1',
};

const BOARD_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function toolOf(tools: ToolDefinition[], name: string): ToolDefinition {
  const found = tools.find((entry) => entry.name === name);
  if (!found) {
    throw new Error(`missing tool ${name}`);
  }
  return found;
}

function fakePort(statuses: BoardStatus[], initialRules: BoardRule[]): IssueTrackerPort {
  const board = boardOf(statuses, [...initialRules]);
  let sequence = 0;
  return {
    listBoards: async () => [board],
    saveBoardRule: async (
      _scope: CapabilityScope,
      _boardId: string,
      rule: BoardRuleInput,
      ruleId?: string,
    ) => {
      sequence += 1;
      const record: BoardRule = {
        id: ruleId ?? `00000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`,
        ...rule,
      };
      const index = board.rules.findIndex((item) => item.id === record.id);
      if (index === -1) {
        board.rules.push(record);
      } else {
        board.rules[index] = record;
      }
      return board;
    },
    deleteBoardRule: async (_scope: CapabilityScope, _boardId: string, ruleId: string) => {
      board.rules = board.rules.filter((item) => item.id !== ruleId);
    },
    previewBoardRule: async () => {
      throw new Error('preview is not used in this spec');
    },
  } as never;
}

function execute(
  port: IssueTrackerPort,
  input: Record<string, unknown>,
): Promise<{ board: IssueBoardRecord; flow: unknown }> {
  const tools = createIssueRuleTools({ issues: port, resolveScope: () => scope });
  return toolOf(tools, 'board_rule_save').execute(input, {} as never) as Promise<{
    board: IssueBoardRecord;
    flow: unknown;
  }>;
}

describe('board_rule_save script contract compatibility', () => {
  test('contract schemas accept a run_script action and script_settled branches', () => {
    const action = RunScriptActionSchema.parse({
      type: 'run_script',
      step: 'lint',
      script: { command: 'bun', args: ['run', 'lint'] },
      verdicts: ['pass', 'reject'],
    });
    expect(action.phase).toBe('gate');
    expect(action.comment).toBe('always');
    expect(action.script.shell).toBe('bash');
    expect(action.script.timeoutS).toBe(30);

    const trigger = ScriptSettledTriggerSchema.parse({
      type: 'script_settled',
      step: 'lint',
      statusKey: 'doing',
      outcomes: ['completed', 'timeout'],
      verdicts: ['pass'],
    });
    expect(trigger.outcomes).toEqual(['completed', 'timeout']);

    expect(
      ScriptSettledTriggerSchema.safeParse({
        type: 'script_settled',
        step: 'lint',
        outcomes: ['completed'],
        verdicts: ['pass'],
        noVerdict: true,
      }).success,
    ).toBe(false);
  });

  test('saves a run_script action and a script_settled trigger through board_rule_save', async () => {
    const port = fakePort([TODO, DOING, DONE], [executorRule(A1, 'doing', 0)]);
    const first = await execute(port, {
      boardId: BOARD_ID,
      name: 'Lint gate after coder',
      trigger: { type: 'run_settled', statusKey: 'doing', outcomes: ['completed'] },
      actions: [
        {
          type: 'run_script',
          step: 'lint',
          script: { command: 'bun', args: ['run', 'lint'], timeoutS: 120 },
          verdicts: ['pass', 'reject'],
          phase: 'gate',
          comment: 'on_failure',
        },
      ],
    });
    const scriptRule = first.board.rules.find((rule) => rule.name === 'Lint gate after coder');
    expect(scriptRule?.actions as unknown).toEqual([
      {
        type: 'run_script',
        step: 'lint',
        script: { command: 'bun', args: ['run', 'lint'], shell: 'bash', timeoutS: 120 },
        verdicts: ['pass', 'reject'],
        phase: 'gate',
        comment: 'on_failure',
      },
    ]);
    expect(() => BoardRuleSchema.parse(scriptRule as unknown)).not.toThrow();

    const second = await execute(port, {
      boardId: BOARD_ID,
      name: 'Lint passed -> done',
      trigger: {
        type: 'script_settled',
        step: 'lint',
        statusKey: 'doing',
        outcomes: ['completed'],
        verdicts: ['pass'],
      },
      actions: [{ type: 'set_status', statusKey: 'done' }],
    });
    const branchRule = second.board.rules.find((rule) => rule.name === 'Lint passed -> done');
    expect(branchRule?.trigger).toEqual({
      type: 'script_settled',
      step: 'lint',
      statusKey: 'doing',
      outcomes: ['completed'],
      verdicts: ['pass'],
    });
    expect(() => BoardRuleSchema.parse(branchRule as unknown)).not.toThrow();
  });

  test('updating a script rule keeps omitted trigger and actions', async () => {
    const port = fakePort([TODO, DOING, DONE], [executorRule(A1, 'doing', 0)]);
    const saved = await execute(port, {
      boardId: BOARD_ID,
      name: 'Lint gate',
      trigger: { type: 'run_settled', statusKey: 'doing', outcomes: ['completed'] },
      actions: [
        {
          type: 'run_script',
          step: 'lint',
          script: { command: 'bun', args: ['run', 'lint'] },
          verdicts: ['pass', 'reject'],
        },
      ],
    });
    const ruleId = saved.board.rules.find((rule) => rule.name === 'Lint gate')?.id;
    if (ruleId === undefined) {
      throw new Error('missing saved script rule');
    }

    const updated = await execute(port, {
      boardId: BOARD_ID,
      ruleId,
      name: 'Renamed lint gate',
    });
    const rule = updated.board.rules.find((entry) => entry.id === ruleId);
    expect(rule?.name).toBe('Renamed lint gate');
    expect(rule?.trigger).toEqual({
      type: 'run_settled',
      statusKey: 'doing',
      outcomes: ['completed'],
    });
    expect(rule?.actions as unknown).toEqual([
      {
        type: 'run_script',
        step: 'lint',
        script: { command: 'bun', args: ['run', 'lint'], shell: 'bash', timeoutS: 30 },
        verdicts: ['pass', 'reject'],
        phase: 'gate',
        comment: 'always',
      },
    ]);
  });
});
