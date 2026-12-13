import { describe, expect, test } from 'bun:test';
import type { BoardRule, BoardStatus, RuleAction, RuleTrigger } from '@harnesys/contracts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { IssueBoardRecord, IssueTrackerPort } from '../../ports/issue-tracker.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
import { createIssueFlowTools } from './create-issue-flow-tools.ts';

const scope: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  hostId: 'host-1',
  sourceIds: [],
  threadId: 'thread-1',
};

const NOW = '2026-01-01T00:00:00.000Z';
const BOARD = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const A1 = '11111111-1111-4111-8111-111111111111';
const T1 = '44444444-4444-4444-8444-444444444444';

const CODER = { kind: 'actor' as const, actorId: 'actor-coder' };

const STATUSES: BoardStatus[] = [
  { key: 'todo', label: 'Todo', category: 'backlog', order: 0, isEntry: true },
  { key: 'doing', label: 'Doing', category: 'started', order: 1, isEntry: false },
  { key: 'done', label: 'Done', category: 'finished', order: 2, isEntry: false },
];

function ruleOf(id: string, trigger: RuleTrigger, actions: RuleAction[]): BoardRule {
  return { id, trigger, actions, conditions: [], guards: [], position: 0, enabled: true };
}

function boardOf(parts: { archivedAt?: string | null; status?: 'active' | 'archived' } = {}) {
  return {
    id: BOARD,
    name: 'Board',
    description: '',
    color: '#000000',
    icon: 'box',
    departmentId: null,
    status: parts.status ?? 'active',
    archivedAt: parts.archivedAt ?? null,
    createdAt: NOW,
    updatedAt: NOW,
    statuses: STATUSES,
    maxConcurrentRuns: null,
    rules: [
      ruleOf(A1, { type: 'status_entered', statusKey: 'doing' }, [
        { type: 'assign', target: CODER },
      ]),
      ruleOf(
        T1,
        {
          type: 'run_settled',
          outcomes: ['completed', 'failed', 'budget-exhausted', 'cancelled'],
          statusKey: 'doing',
        },
        [{ type: 'set_status', statusKey: 'done' }],
      ),
    ],
  } satisfies IssueBoardRecord;
}

function toolOf(): ToolDefinition {
  const found = createIssueFlowTools({
    issues: {} as never,
    resolveScope: () => scope,
  }).find((entry) => entry.name === 'board_flow_get');
  if (!found) {
    throw new Error('missing tool board_flow_get');
  }
  return found;
}

function issuesOf(boards: IssueBoardRecord[], captured: { listed: number }): IssueTrackerPort {
  return {
    listBoards: async () => {
      captured.listed += 1;
      return boards;
    },
  } as never;
}

function execute(issues: IssueTrackerPort, input: unknown) {
  const tools = createIssueFlowTools({ issues, resolveScope: () => scope });
  const flowTool = tools.find((entry) => entry.name === 'board_flow_get');
  if (!flowTool) {
    throw new Error('missing tool board_flow_get');
  }
  return flowTool.execute(input, {} as never) as Promise<unknown>;
}

describe('board_flow_get', () => {
  test('returns the board flow derived from its rules', async () => {
    const captured = { listed: 0 };
    const result = (await execute(issuesOf([boardOf()], captured), { boardId: BOARD })) as {
      boardId: string;
      maxConcurrentRuns: number | null;
      mode: string;
      nodes: unknown[];
      edges: unknown[];
      warnings: unknown[];
    };
    expect(captured.listed).toBe(1);
    expect(result.boardId).toBe(BOARD);
    expect(result.maxConcurrentRuns).toBeNull();
    expect(result.mode).toBe('flow');
    expect(result.warnings).toEqual([]);
    expect(result.nodes).toHaveLength(3);
    expect(result.nodes[1]).toEqual({
      statusKey: 'doing',
      label: 'Doing',
      category: 'started',
      entry: false,
      maxRunsPerStatus: null,
      maxConcurrentRuns: null,
      assignTarget: CODER,
    });
    expect(result.edges).toEqual([
      {
        kind: 'run_settled',
        fromStatusKey: 'doing',
        outcomes: ['completed', 'failed', 'budget-exhausted', 'cancelled'],
        verdicts: null,
        toStatusKey: 'done',
        assignTarget: null,
        conditions: [],
        ruleId: T1,
        enabled: true,
        retry: false,
      },
    ]);
  });

  test('rejects a board id that is not in the organization', async () => {
    const result = await execute(issuesOf([], { listed: 0 }), { boardId: BOARD });
    expect(result).toEqual({
      error: `board ${BOARD} is not in this organization; call issue_board_list for the board ids`,
    });
  });

  test('rejects an archived board with a restore instruction', async () => {
    const result = await execute(
      issuesOf([boardOf({ status: 'archived', archivedAt: NOW })], { listed: 0 }),
      { boardId: BOARD },
    );
    expect(result).toEqual({
      error: `board ${BOARD} is archived; restore it with board_archive (archived=false) before reading its flow`,
    });
  });

  test('is read-only and says so together with mode and warnings', () => {
    const flowTool = toolOf();
    expect(flowTool.sideEffect).toBe('read');
    expect(flowTool.description).toContain('Read-only');
    expect(flowTool.description).toContain('derived from its automation rules');
    expect(flowTool.description).toContain('manual board is valid');
    expect(flowTool.description).toContain('mode="flow"');
    expect(flowTool.description).toContain('missing-executor');
    expect(flowTool.description).toContain('dead-ref');
    expect(flowTool.description).toContain('never warned as cycles');
    expect(flowTool.description).toContain('verdicts (null without a verdict filter');
    expect(flowTool.description).toContain(
      'maxConcurrentRuns (the board concurrency limit; null when the board sets none)',
    );
    expect(flowTool.description).toContain(
      'maxConcurrentRuns (the per-column concurrency limit; null when the column sets none)',
    );
  });

  test('passes board and column concurrency limits through', async () => {
    const board: IssueBoardRecord = {
      ...boardOf(),
      maxConcurrentRuns: 4,
      statuses: STATUSES.map((status) =>
        status.key === 'doing' ? { ...status, maxConcurrentRuns: 2 } : status,
      ),
    };
    const result = (await execute(issuesOf([board], { listed: 0 }), { boardId: BOARD })) as {
      maxConcurrentRuns: number | null;
      nodes: Array<{ statusKey: string; maxConcurrentRuns: number | null }>;
    };
    expect(result.maxConcurrentRuns).toBe(4);
    expect(result.nodes.find((node) => node.statusKey === 'doing')?.maxConcurrentRuns).toBe(2);
  });
});
