import { describe, expect, test } from 'bun:test';
import type { BoardRulePreview } from '@harnesys/contracts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { BoardRuleInput, IssueTrackerPort } from '../../ports/issue-tracker.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
import { createBoardStatusTools } from './create-board-status-tools.ts';
import { createIssueMetaTools } from './create-issue-meta-tools.ts';
import { createIssueRuleTools } from './create-issue-rule-tools.ts';

const scope: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  hostId: 'host-1',
  sourceIds: [],
  threadId: 'thread-1',
};

function toolOf(tools: ToolDefinition[], name: string): ToolDefinition {
  const found = tools.find((entry) => entry.name === name);
  if (!found) {
    throw new Error(`missing tool ${name}`);
  }
  return found;
}

const preview: BoardRulePreview = {
  ruleId: null,
  matchedRuleIds: [],
  skippedRules: [],
  assignee: null,
  executionProfileId: null,
  targetStatusKey: 'doing',
  finalStatusKey: 'doing',
  addLabelIds: [],
  removeLabelIds: [],
  unassign: false,
  notifications: [],
  stopped: false,
  dispatch: 'none',
};

function rulePortFake(captured: { saved: unknown[]; previews: unknown[] }): IssueTrackerPort {
  return {
    listBoards: async () => [
      {
        id: 'board-1',
        orgId: 'org-1',
        name: 'Board',
        description: '',
        color: '#000000',
        icon: 'box',
        status: 'active',
        archivedAt: null,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        statuses: [
          { key: 'todo', label: 'Todo', category: 'backlog', order: 0, isEntry: true },
          { key: 'doing', label: 'Doing', category: 'started', order: 1, isEntry: false },
        ],
        rules: [],
      },
    ],
    saveBoardRule: async (_scope: CapabilityScope, _boardId: string, rule: BoardRuleInput) => {
      captured.saved.push(rule);
      return {} as never;
    },
    previewBoardRule: async (
      _scope: CapabilityScope,
      _boardId: string,
      _issueId: string,
      rule: BoardRuleInput,
      ruleId?: string,
    ) => {
      captured.previews.push({ rule, ruleId });
      return preview;
    },
  } as never;
}

describe('board_rule_save schema shapes', () => {
  const ruleTools = () => createIssueRuleTools({ issues: {} as never, resolveScope: () => scope });

  test('run_settled and script_settled triggers expose a required outcomes list including cancelled and timeout', () => {
    const outcomes = (
      toolOf(ruleTools(), 'board_rule_save').input as {
        properties: {
          trigger: { properties: { outcomes: { minItems: number; items: { enum: string[] } } } };
        };
      }
    ).properties.trigger.properties.outcomes;
    expect(outcomes.minItems).toBe(1);
    expect(outcomes.items.enum).toEqual([
      'completed',
      'failed',
      'budget-exhausted',
      'cancelled',
      'timeout',
    ]);
  });

  test('attempts condition exposes scope and op enums', () => {
    const condition = (
      toolOf(ruleTools(), 'board_rule_save').input as {
        properties: {
          conditions: {
            items: {
              properties: {
                scope: { enum: string[] };
                op: { enum: string[] };
              };
            };
          };
        };
      }
    ).properties.conditions.items.properties;
    expect(condition.scope.enum).toEqual(['status', 'assignee', 'rule']);
    expect(condition.op.enum).toEqual(['gte', 'eq', 'lt']);
  });

  test('actions document redispatch via the shared agentId field', () => {
    const agentId = (
      toolOf(ruleTools(), 'board_rule_save').input as {
        properties: {
          actions: { items: { properties: { agentId: { description: string } } } };
        };
      }
    ).properties.actions.items.properties.agentId;
    expect(agentId.description).toContain('redispatch');
  });
});

describe('board_rule_save preview', () => {
  const ruleInput = {
    trigger: { type: 'status_entered', statusKey: 'doing' },
    actions: [{ type: 'assign', target: { kind: 'actor', actorId: 'actor-1' } }],
  };

  function execute(issues: IssueTrackerPort, input: Record<string, unknown>) {
    const tools = createIssueRuleTools({ issues, resolveScope: () => scope });
    return toolOf(tools, 'board_rule_save').execute(input, {} as never) as Promise<unknown>;
  }

  test('preview requires issueId', async () => {
    const result = await execute(rulePortFake({ saved: [], previews: [] }), {
      boardId: 'board-1',
      preview: true,
      ...ruleInput,
    });
    expect(result).toEqual({ error: 'board_rule_save preview requires issueId' });
  });

  test('preview runs the port preview with the merged rule and never saves', async () => {
    const captured = { saved: [] as unknown[], previews: [] as unknown[] };
    const result = (await execute(rulePortFake(captured), {
      boardId: 'board-1',
      issueId: 'issue-1',
      preview: true,
      ...ruleInput,
    })) as { preview: BoardRulePreview };
    expect(captured.saved).toHaveLength(0);
    expect(captured.previews).toHaveLength(1);
    const call = captured.previews[0] as { rule: Record<string, unknown>; ruleId?: string };
    expect(call.ruleId).toBeUndefined();
    expect(call.rule).toEqual({
      ...ruleInput,
      conditions: [],
      guards: [],
      position: 0,
      enabled: true,
    });
    expect(result.preview).toEqual(preview);
  });

  test('preview rejects an invalid rule with a named field before calling the port', async () => {
    const captured = { saved: [] as unknown[], previews: [] as unknown[] };
    const result = (await execute(rulePortFake(captured), {
      boardId: 'board-1',
      issueId: 'issue-1',
      preview: true,
      trigger: { type: 'run_settled' },
      actions: [{ type: 'set_status', statusKey: 'doing' }],
    })) as { error: string };
    expect(result.error).toContain('trigger.outcomes');
    expect(result.error).toContain('settled outcomes');
    expect(captured.saved).toHaveLength(0);
    expect(captured.previews).toHaveLength(0);
  });

  test('the description names the no-write preview and the preview parameter carries its fields', () => {
    const tools = createIssueRuleTools({ issues: {} as never, resolveScope: () => scope });
    const tool = toolOf(tools, 'board_rule_save');
    const description = tool.description;
    const preview = (
      tool.input as {
        properties: { preview: { description: string } };
      }
    ).properties.preview.description;
    expect(description).toContain('preview=true with issueId');
    expect(description).toContain(
      'evaluates the payload with the real fire engine and writes nothing',
    );
    expect(description).toContain('issue-ops skill');
    expect(preview).toContain('finalStatusKey');
    expect(preview).toContain('matchedRuleIds');
    expect(preview).toContain('skippedRules');
  });
});

describe('board status cap override schema', () => {
  const statusTools = () =>
    createBoardStatusTools({ issues: {} as never, resolveScope: () => scope });

  test('board_status accepts a nullable maxRunsPerStatus override', () => {
    const field = (
      toolOf(statusTools(), 'board_status').input as {
        properties: {
          maxRunsPerStatus?: {
            oneOf: Array<{ type: string; minimum?: number }>;
          };
        };
      }
    ).properties.maxRunsPerStatus;
    expect(field).toBeDefined();
    expect(field?.oneOf).toContainEqual({ type: 'integer', minimum: 1 });
    expect(field?.oneOf).toContainEqual({ type: 'null' });
  });
});

describe('board run cap schema', () => {
  const metaTools = () => createIssueMetaTools({ issues: {} as never, resolveScope: () => scope });

  test('board action tool accepts a positive-integer board-default cap', () => {
    const field = (
      toolOf(metaTools(), 'board').input as {
        properties: {
          maxRunsPerStatus?: { type: string; minimum: number; description: string };
        };
      }
    ).properties.maxRunsPerStatus;
    expect(field?.type).toBe('integer');
    expect(field?.minimum).toBe(1);
    expect(field?.description).toContain('run cap');
  });

  test('issue_board_list documents the cap surface and exposes filter/paging fields', () => {
    const boardList = toolOf(metaTools(), 'issue_board_list');
    expect(boardList.description).toContain('attempts');
    expect(boardList.description).toContain('maxRunsPerStatus');
    expect(boardList.description).toContain('maxConcurrentRuns');
    expect(Object.keys(boardList.input.properties ?? {})).toEqual([
      'boardId',
      'compact',
      'limit',
      'offset',
    ]);
  });

  test('issue_board_list filters by boardId, compacts rules and pages the result', async () => {
    const boards = [
      { id: 'board-1', rules: [{ id: 'r-1' }, { id: 'r-2' }] },
      { id: 'board-2', rules: [] },
    ];
    const boardList = toolOf(
      createIssueMetaTools({
        issues: { listBoards: async () => boards } as never,
        resolveScope: () => scope,
      }),
      'issue_board_list',
    );
    const page = (await boardList.execute({ compact: true, limit: 1 }, {} as never)) as {
      items: Array<Record<string, unknown>>;
      count: number;
      total: number;
      nextOffset?: number;
    };
    expect(page.count).toBe(1);
    expect(page.total).toBe(2);
    expect(page.nextOffset).toBe(1);
    expect(page.items[0]).toMatchObject({ id: 'board-1', ruleCount: 2 });
    expect(page.items[0]).not.toHaveProperty('rules');
    const filtered = (await boardList.execute(
      { boardId: 'board-2', compact: true },
      {} as never,
    )) as {
      items: Array<Record<string, unknown>>;
    };
    expect(filtered.items.map((item) => item.id)).toEqual(['board-2']);
    const missing = (await boardList.execute({ boardId: 'missing' }, {} as never)) as {
      error?: string;
    };
    expect(missing.error).toContain('issue board not found: missing');
  });
});

describe('board concurrency limit schema', () => {
  const metaTools = () => createIssueMetaTools({ issues: {} as never, resolveScope: () => scope });
  const statusTools = () =>
    createBoardStatusTools({ issues: {} as never, resolveScope: () => scope });

  interface ConcurrencyField {
    oneOf: Array<{ type: string; minimum?: number }>;
    description: string;
  }

  function concurrencyField(
    toolName: string,
    tools: ToolDefinition[],
  ): ConcurrencyField | undefined {
    return (
      toolOf(tools, toolName).input as {
        properties: { maxConcurrentRuns?: ConcurrencyField };
      }
    ).properties.maxConcurrentRuns;
  }

  test('board action tool exposes a nullable concurrency limit', () => {
    const field = concurrencyField('board', metaTools());
    expect(field?.oneOf).toContainEqual({ type: 'integer', minimum: 1 });
    expect(field?.oneOf).toContainEqual({ type: 'null' });
    expect(field?.description).toContain('capacity');
  });

  test('board_status exposes a nullable column concurrency limit', () => {
    const field = concurrencyField('board_status', statusTools());
    expect(field?.oneOf).toContainEqual({ type: 'integer', minimum: 1 });
    expect(field?.oneOf).toContainEqual({ type: 'null' });
    expect(field?.description).toContain('capacity');
  });
});
