import { describe, expect, test } from 'bun:test';
import { type BoardRule, BoardRuleSchema, type BoardStatus } from '@harnesys/contracts';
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

async function executeRaw(
  port: IssueTrackerPort,
  input: Record<string, unknown>,
): Promise<unknown> {
  const tools = createIssueRuleTools({ issues: port, resolveScope: () => scope });
  return await toolOf(tools, 'board_rule_save').execute(input, {} as never);
}

describe('board_rule_save contract validation', () => {
  test('saves every trigger, condition, guard and action shape through the contracts schema', async () => {
    const port = fakePort([TODO, DOING, DONE], [executorRule(A1, 'doing', 0)]);
    const labelId = '33333333-3333-4333-8333-333333333333';
    const agentId = '22222222-2222-4222-8222-222222222222';
    const workflowId = '11111111-1111-4111-8111-111111111111';

    const allShapes = (await executeRaw(port, {
      boardId: BOARD_ID,
      name: 'All shapes',
      trigger: { type: 'status_entered', statusKey: 'doing' },
      conditions: [
        { type: 'has_label', labelId },
        { type: 'has_not_label', labelId },
        { type: 'has_priority', priority: 2 },
        { type: 'has_type', issueType: 'task' },
        { type: 'has_open_blockers', value: true },
        { type: 'assignee_kind', value: 'agent' },
        { type: 'attempts', scope: 'status', op: 'lt', value: 3 },
      ],
      guards: [
        { check: { type: 'has_source' }, onFail: 'skip' },
        { check: { type: 'has_label', labelId }, onFail: 'block', reason: 'needs label' },
        { check: { type: 'no_open_blockers' }, onFail: 'needs_owner' },
      ],
      actions: [
        { type: 'assign', target: { kind: 'actor', actorId: 'actor-1' } },
        { type: 'redispatch', agentId },
        { type: 'wake_agent', agentId },
        { type: 'set_status', statusKey: 'done' },
        { type: 'add_label', labelId },
        { type: 'remove_label', labelId },
        { type: 'unassign' },
        {
          type: 'notify',
          targets: [
            { targetKind: 'actor', actorId: 'actor-1' },
            { targetKind: 'department-lead', departmentId: 'dept-1' },
            { targetKind: 'department-members', departmentId: 'dept-1' },
            { targetKind: 'org-role', role: 'owner' },
            { targetKind: 'assignee' },
            { targetKind: 'assignee-department-lead' },
            { targetKind: 'author' },
          ],
          text: 'hello',
        },
        { type: 'stop' },
        {
          type: 'run_script',
          step: 'lint',
          script: {
            command: 'bun',
            args: ['run', 'lint'],
            shell: 'sh',
            timeoutS: 10,
            env: { CI: '1' },
          },
          verdicts: ['pass'],
          phase: 'effect',
          comment: 'never',
        },
        {
          type: 'run_workflow',
          step: 'pipe',
          workflowId,
          workflowVersion: 2,
          args: { mode: 'full' },
          verdicts: ['ok'],
          phase: 'gate',
          comment: 'on_failure',
        },
      ],
    })) as { board: IssueBoardRecord };
    const allRule = allShapes.board.rules.find((rule) => rule.name === 'All shapes');
    expect(allRule?.conditions).toHaveLength(7);
    expect(allRule?.guards).toHaveLength(3);
    expect(allRule?.actions).toHaveLength(11);
    expect(() => BoardRuleSchema.parse(allRule as unknown)).not.toThrow();

    const extraTriggers = [
      {
        name: 'On create',
        trigger: { type: 'issue_created' },
        actions: [{ type: 'assign', target: { kind: 'actor', actorId: 'actor-1' } }],
      },
      {
        name: 'Run without verdict',
        trigger: {
          type: 'run_settled',
          statusKey: 'doing',
          outcomes: ['completed'],
          noVerdict: true,
        },
        actions: [{ type: 'set_status', statusKey: 'done' }],
      },
      {
        name: 'Workflow settled',
        trigger: {
          type: 'workflow_settled',
          step: 'pipe',
          statusKey: 'doing',
          outcomes: ['completed', 'failed', 'timeout', 'cancelled'],
          verdicts: ['ok'],
        },
        actions: [{ type: 'set_status', statusKey: 'done' }],
      },
    ];
    for (const entry of extraTriggers) {
      const saved = (await executeRaw(port, { boardId: BOARD_ID, ...entry })) as {
        board: IssueBoardRecord;
      };
      const rule = saved.board.rules.find((candidate) => candidate.name === entry.name);
      expect(() => BoardRuleSchema.parse(rule as unknown)).not.toThrow();
    }
  });

  test('rejects invalid rules with the field path and the next step', async () => {
    const port = fakePort([TODO, DOING, DONE], [executorRule(A1, 'doing', 0)]);
    const cases: Array<{
      input: Record<string, unknown>;
      field: string;
      next: string;
    }> = [
      {
        input: { trigger: { type: 'status_entered' }, actions: [{ type: 'unassign' }] },
        field: 'trigger.statusKey',
        next: 'issue_board_list',
      },
      {
        input: {
          trigger: { type: 'run_settled' },
          actions: [{ type: 'set_status', statusKey: 'done' }],
        },
        field: 'trigger.outcomes',
        next: 'settled outcomes',
      },
      {
        input: {
          trigger: {
            type: 'run_settled',
            outcomes: ['completed'],
            verdicts: ['ok'],
            noVerdict: true,
          },
          actions: [{ type: 'unassign' }],
        },
        field: 'trigger',
        next: 'drop one of them',
      },
      {
        input: {
          trigger: { type: 'script_settled', outcomes: ['completed'] },
          actions: [{ type: 'unassign' }],
        },
        field: 'trigger.step',
        next: 'step slug',
      },
      {
        input: {
          trigger: { type: 'status_entered', statusKey: 'doing' },
          actions: [{ type: 'run_script', step: 'lint' }],
        },
        field: 'actions.0.script',
        next: 'pass script',
      },
      {
        input: {
          trigger: { type: 'status_entered', statusKey: 'doing' },
          actions: [{ type: 'run_workflow', step: 'pipe' }],
        },
        field: 'actions.0.workflowId',
        next: 'published workflow',
      },
      {
        input: {
          trigger: { type: 'status_entered', statusKey: 'doing' },
          actions: [{ type: 'set_status' }],
        },
        field: 'actions.0.statusKey',
        next: 'issue_board_list',
      },
      {
        input: {
          trigger: { type: 'status_entered', statusKey: 'doing' },
          actions: [{ type: 'notify', targets: [{ targetKind: 'actor', actorId: 'actor-1' }] }],
        },
        field: 'actions.0.text',
        next: 'notify needs targets[] and text',
      },
      {
        input: { trigger: { type: 'nope' }, actions: [{ type: 'unassign' }] },
        field: 'trigger.type',
        next: 'schema enum',
      },
    ];

    for (const entry of cases) {
      const result = (await executeRaw(port, {
        boardId: BOARD_ID,
        ...entry.input,
      })) as { error?: string };
      expect(result.error).toContain(entry.field);
      expect(result.error).toContain(entry.next);
    }

    const missing = (await executeRaw(port, { boardId: BOARD_ID })) as { error?: string };
    expect(missing.error).toContain('requires trigger and actions');
    expect(missing.error).toContain('ruleId');

    const unknownRule = (await executeRaw(port, {
      boardId: BOARD_ID,
      ruleId: '99999999-9999-4999-8999-999999999999',
    })) as { error?: string };
    expect(unknownRule.error).toContain('unknown rule on this board');
    expect(unknownRule.error).toContain('issue_board_list');
  });
});
