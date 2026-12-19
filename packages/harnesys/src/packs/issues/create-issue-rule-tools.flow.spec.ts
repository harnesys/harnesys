import { describe, expect, test } from 'bun:test';
import type { BoardFlowMode, BoardFlowWarning, BoardRule, BoardStatus } from '@harnesys/contracts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  BoardRuleInput,
  IssueBoardRecord,
  IssueTrackerPort,
} from '../../ports/issue-tracker.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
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
  T2,
  TODO,
} from './board-flow.fixtures.ts';
import { createIssueRuleTools } from './create-issue-rule-tools.ts';

const scope: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  hostId: 'host-1',
  sourceIds: [],
  threadId: 'thread-1',
};

interface FlowResponse {
  board: IssueBoardRecord;
  flow: { mode: BoardFlowMode; warnings: BoardFlowWarning[] };
}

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
  name: string,
  input: Record<string, unknown>,
): Promise<unknown> {
  const tools = createIssueRuleTools({ issues: port, resolveScope: () => scope });
  return toolOf(tools, name).execute(input, {} as never) as Promise<unknown>;
}

const edge = {
  trigger: { type: 'run_settled', statusKey: 'doing', outcomes: ['completed'] },
  actions: [{ type: 'set_status', statusKey: 'done' }],
};

describe('board_rule_save returns the board flow', () => {
  test('an edge that covers only completed warns about the missing outcomes', async () => {
    const port = fakePort([TODO, DOING, DONE], [executorRule(A1, 'doing', 0)]);
    const result = (await execute(port, 'board_rule_save', {
      boardId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      ...edge,
    })) as FlowResponse;
    expect(result.board.rules).toHaveLength(2);
    expect(result.flow.mode).toBe('flow');
    expect(result.flow.warnings).toEqual([
      {
        kind: 'missing-outcome',
        message: expect.stringContaining('doing'),
        statusKey: 'doing',
        missingOutcomes: ['failed', 'budget-exhausted', 'cancelled'],
      },
    ]);
  });

  test('a complete two-column loop saves with an unbounded-cycle warning', async () => {
    const port = fakePort(
      [TODO, DOING, REVIEW, DONE],
      [executorRule(A1, 'doing', 0), executorRule(A2, 'review', 1)],
    );
    await execute(port, 'board_rule_save', {
      boardId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      trigger: { type: 'run_settled', statusKey: 'doing', outcomes: ALL_OUTCOMES },
      actions: [{ type: 'set_status', statusKey: 'review' }],
    });
    const result = (await execute(port, 'board_rule_save', {
      boardId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      trigger: { type: 'run_settled', statusKey: 'review', outcomes: ALL_OUTCOMES },
      actions: [{ type: 'set_status', statusKey: 'doing' }],
    })) as FlowResponse;
    expect(result.board.rules).toHaveLength(4);
    expect(result.flow.mode).toBe('flow');
    expect(result.flow.warnings).toEqual([
      {
        kind: 'unbounded-cycle',
        message: expect.stringContaining('cycle doing → review'),
        statusKeys: ['doing', 'review'],
        ruleIds: [expect.any(String), expect.any(String)],
      },
    ]);
  });

  test('a manual board returns mode manual and no warnings', async () => {
    const port = fakePort([TODO, DOING, DONE], []);
    const result = (await execute(port, 'board_rule_save', {
      boardId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      trigger: { type: 'status_entered', statusKey: 'doing' },
      actions: [{ type: 'assign', target: CODER }],
    })) as FlowResponse;
    expect(result.flow.mode).toBe('manual');
    expect(result.flow.warnings).toEqual([]);
  });
});

describe('board_rule_delete returns the recomputed board flow', () => {
  test('deleting one loop edge leaves the flow warning about the stranded column', async () => {
    const port = fakePort(
      [TODO, DOING, REVIEW, DONE],
      [
        executorRule(A1, 'doing', 0),
        executorRule(A2, 'review', 1),
        settleRule({
          id: T2,
          position: 2,
          statusKey: 'review',
          outcomes: ALL_OUTCOMES,
          actions: [{ type: 'set_status', statusKey: 'doing' }],
        }),
        settleRule({
          id: '77777777-7777-4777-8777-777777777777',
          position: 3,
          statusKey: 'doing',
          outcomes: ALL_OUTCOMES,
          actions: [{ type: 'set_status', statusKey: 'review' }],
        }),
      ],
    );
    const result = (await execute(port, 'board_rule_delete', {
      boardId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      ruleId: T2,
      confirm: true,
    })) as FlowResponse & { deleted: true };
    expect(result.deleted).toBe(true);
    expect(result.board.rules.map((rule) => rule.id)).not.toContain(T2);
    expect(result.flow.mode).toBe('flow');
    expect(result.flow.warnings).toEqual([
      {
        kind: 'dead-end',
        message: expect.stringContaining('review'),
        statusKey: 'review',
      },
    ]);
  });
});

describe('board rule tool descriptions document the flow payload', () => {
  test('both rule tools state the flow audit in one shared wording', () => {
    const tools = createIssueRuleTools({ issues: {} as never, resolveScope: () => scope });
    for (const name of ['board_rule_save', 'board_rule_delete'] as const) {
      const description = toolOf(tools, name).description;
      expect(description).toContain('settle graph after the change: { mode, warnings }');
      expect(description).toContain('ready only when warnings is empty');
      expect(description).toContain('board_flow_get returns the same audit with nodes, edges');
      expect(description).toContain('script-dead-ref');
      expect(description).toContain('script-duplicate-step');
    }
  });
});
