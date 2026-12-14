import { describe, expect, test } from 'bun:test';
import type {
  BoardFlow,
  BoardRule,
  BoardStatus,
  RuleAction,
  RuleTrigger,
} from '@harnesys/contracts';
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
const T2 = '55555555-5555-4555-8555-555555555555';
const T3 = '66666666-6666-4666-8666-666666666666';

const CODER = { kind: 'actor' as const, actorId: 'actor-coder' };

const STATUSES: BoardStatus[] = [
  { key: 'todo', label: 'Todo', category: 'backlog', order: 0, isEntry: true },
  { key: 'doing', label: 'Doing', category: 'started', order: 1, isEntry: false },
  { key: 'done', label: 'Done', category: 'finished', order: 2, isEntry: false },
];

const FOUR_STATUSES: BoardStatus[] = [
  { key: 'todo', label: 'Todo', category: 'backlog', order: 0, isEntry: true },
  { key: 'doing', label: 'Doing', category: 'started', order: 1, isEntry: false },
  { key: 'review', label: 'Review', category: 'started', order: 2, isEntry: false },
  { key: 'done', label: 'Done', category: 'finished', order: 3, isEntry: false },
];

function ruleOf(
  id: string,
  trigger: RuleTrigger,
  actions: RuleAction[],
  enabled = true,
): BoardRule {
  return { id, trigger, actions, conditions: [], guards: [], position: 0, enabled };
}

function boardOf(
  parts: {
    archivedAt?: string | null;
    status?: 'active' | 'archived';
    rules?: BoardRule[];
    statuses?: BoardStatus[];
  } = {},
) {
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
    statuses: parts.statuses ?? STATUSES,
    maxConcurrentRuns: null,
    rules: parts.rules ?? [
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
    expect(result.nodes[1]).toMatchObject({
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
        noVerdict: false,
        toStatusKey: 'done',
        assignTarget: null,
        conditions: [],
        ruleId: T1,
        enabled: true,
        retry: false,
      },
    ]);
  });

  test('an unfiltered edge flips the column coverage and keeps the verdict branches listed', async () => {
    const result = (await execute(
      issuesOf(
        [
          boardOf({
            rules: [
              ruleOf(A1, { type: 'status_entered', statusKey: 'doing' }, [
                { type: 'assign', target: CODER },
              ]),
              ruleOf(
                T1,
                {
                  type: 'run_settled',
                  statusKey: 'doing',
                  outcomes: ['completed'],
                  verdicts: ['approved'],
                },
                [{ type: 'set_status', statusKey: 'done' }],
              ),
              ruleOf(T3, { type: 'run_settled', statusKey: 'doing', outcomes: ['completed'] }, [
                { type: 'set_status', statusKey: 'done' },
              ]),
            ],
          }),
        ],
        { listed: 0 },
      ),
      { boardId: BOARD },
    )) as BoardFlow;
    const completed = result.nodes
      .find((node) => node.statusKey === 'doing')
      ?.outcomes.find((entry) => entry.outcome === 'completed');
    expect(completed).toEqual({
      outcome: 'completed',
      ruleIds: [T1, T3],
      unfiltered: true,
      noVerdict: false,
      verdicts: ['approved'],
    });
  });

  test('a global edge counts for every started column and a disabled edge is ignored', async () => {
    const result = (await execute(
      issuesOf(
        [
          boardOf({
            statuses: FOUR_STATUSES,
            rules: [
              ruleOf(A1, { type: 'status_entered', statusKey: 'doing' }, [
                { type: 'assign', target: CODER },
              ]),
              ruleOf(
                T2,
                {
                  type: 'run_settled',
                  statusKey: 'doing',
                  outcomes: ['completed'],
                  noVerdict: true,
                },
                [{ type: 'set_status', statusKey: 'done' }],
                false,
              ),
              ruleOf(T3, { type: 'run_settled', outcomes: ['completed'] }, [
                { type: 'set_status', statusKey: 'done' },
              ]),
            ],
          }),
        ],
        { listed: 0 },
      ),
      { boardId: BOARD },
    )) as BoardFlow;
    expect(result.nodes.map((node) => [node.statusKey, node.outcomes[0]?.ruleIds])).toEqual([
      ['todo', []],
      ['doing', [T3]],
      ['review', [T3]],
      ['done', []],
    ]);
    const backlog = result.nodes[0]?.outcomes ?? [];
    expect(backlog).toHaveLength(4);
    expect(backlog.every((entry) => entry.ruleIds.length === 0)).toBe(true);
    expect(backlog.every((entry) => !entry.unfiltered && !entry.noVerdict)).toBe(true);
    expect(backlog.every((entry) => entry.verdicts.length === 0)).toBe(true);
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
    expect(flowTool.description).toContain('unbounded-cycle');
    expect(flowTool.description).toContain('complementary on the same scope');
    expect(flowTool.description).toContain('verdicts (null without a verdict filter');
    expect(flowTool.description).toContain(
      'noVerdict (true only when the edge branches after settle',
    );
    expect(flowTool.description).toContain(
      'maxConcurrentRuns (the board concurrency limit; null when the board sets none)',
    );
    expect(flowTool.description).toContain(
      'maxConcurrentRuns (the per-column concurrency limit; null when the column sets none)',
    );
    expect(flowTool.description).toContain('outcomes (per-outcome branch coverage');
    expect(flowTool.description).toContain('outcomes[].unfiltered');
    expect(flowTool.description).toContain('does not prove branch coverage');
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
