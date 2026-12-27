import { describe, expect, test } from 'bun:test';
import { defaultGateForTool } from '../../application/permissions.ts';
import { validateToolInput } from '../../application/tool-registry.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { IssueTrackerPort } from '../../ports/issue-tracker.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
import { createIssueMetaTools } from './create-issue-meta-tools.ts';
import { issuesCapability } from './index.ts';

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

const BOARD_OLD_NAMES = [
  'board_create',
  'board_update',
  'board_archive',
  'board_delete',
  'board_unit_set',
] as const;

interface BoardCall {
  method: string;
  args: unknown[];
}

function boardPort(calls: BoardCall[]): IssueTrackerPort {
  return {
    createBoard: async (...args: unknown[]) => {
      calls.push({ method: 'createBoard', args });
      return { id: 'board-new', ...(args[1] as Record<string, unknown>) };
    },
    updateBoard: async (...args: unknown[]) => {
      calls.push({ method: 'updateBoard', args });
      return { id: args[1] as string, ...(args[2] as Record<string, unknown>) };
    },
    setBoardArchive: async (...args: unknown[]) => {
      calls.push({ method: 'setBoardArchive', args });
      return { id: args[1] as string, status: args[2] ? 'archived' : 'active' };
    },
    deleteBoard: async (...args: unknown[]) => {
      calls.push({ method: 'deleteBoard', args });
    },
  } as never;
}

function boardTool(calls: BoardCall[] = []): ToolDefinition {
  return toolOf(
    createIssueMetaTools({ issues: boardPort(calls), resolveScope: () => scope }),
    'board',
  );
}

describe('board action tool', () => {
  test('replaces the five board CRUD tools with one flat action schema in code and pack meta', () => {
    const tools = createIssueMetaTools({ issues: {} as never, resolveScope: () => scope });
    const names = tools.map((entry) => entry.name);
    expect(names).toContain('board');
    for (const old of BOARD_OLD_NAMES) {
      expect(names).not.toContain(old);
      expect(issuesCapability.meta.tools.map((entry) => entry.name)).not.toContain(old);
    }
    expect(issuesCapability.meta.tools.map((entry) => entry.name)).toContain('board');
    const schema = toolOf(tools, 'board').input as {
      properties: Record<string, { enum?: string[]; oneOf?: unknown }>;
      required?: string[];
    };
    expect(schema).not.toHaveProperty('oneOf');
    expect(schema.properties.action?.enum).toEqual([
      'create',
      'update',
      'archive',
      'delete',
      'unit_set',
    ]);
    expect(schema.required).toEqual(['action']);
    for (const field of [
      'boardId',
      'name',
      'description',
      'color',
      'icon',
      'template',
      'maxRunsPerStatus',
      'maxConcurrentRuns',
      'departmentId',
      'archived',
      'confirm',
    ]) {
      expect(schema.properties).toHaveProperty(field);
    }
  });

  test('validates flat input and rejects unknown actions and extra fields', () => {
    const tool = boardTool();
    expect(
      validateToolInput(tool.input, { action: 'create', name: 'Ops', template: 'dev' }).ok,
    ).toBe(true);
    expect(validateToolInput(tool.input, { action: 'update', boardId: 'b1' }).ok).toBe(true);
    expect(
      validateToolInput(tool.input, { action: 'unit_set', boardId: 'b1', departmentId: null }).ok,
    ).toBe(true);
    expect(validateToolInput(tool.input, { action: 'archive', boardId: 'b1' }).ok).toBe(true);
    expect(
      validateToolInput(tool.input, { action: 'delete', boardId: 'b1', confirm: true }).ok,
    ).toBe(true);
    expect(validateToolInput(tool.input, { action: 'bogus' }).ok).toBe(false);
    expect(
      validateToolInput(tool.input, { action: 'create', name: 'Ops', template: 'nope' }).ok,
    ).toBe(false);
    expect(
      validateToolInput(tool.input, { action: 'create', name: 'Ops', template: 'dev', extra: true })
        .ok,
    ).toBe(false);
  });

  test('declares destructive max side effect with per-action side effects', () => {
    const tool = boardTool();
    expect(tool.sideEffect).toBe('destructive');
    expect(tool.operations).toBeUndefined();
    expect(tool.sideEffectFor?.({ action: 'delete' })).toBe('destructive');
    expect(tool.sideEffectFor?.({ action: 'create' })).toBe('write');
    expect(tool.sideEffectFor?.({ action: 'update' })).toBe('write');
    expect(tool.operationsFor).toBeUndefined();
    expect(defaultGateForTool(tool, { action: 'create' })).toBe('ask');
    expect(defaultGateForTool(tool, { action: 'delete' })).toBe('ask');
  });

  test('action create forwards the template, fields, run cap and concurrency limit', async () => {
    const calls: BoardCall[] = [];
    const result = await boardTool(calls).execute(
      {
        action: 'create',
        name: 'Delivery',
        template: 'dev',
        description: 'Board',
        color: '#112233',
        icon: 'box',
        maxRunsPerStatus: 4,
        maxConcurrentRuns: 2,
      },
      {} as never,
    );
    expect(result).toEqual({
      id: 'board-new',
      name: 'Delivery',
      template: 'dev',
      description: 'Board',
      color: '#112233',
      icon: 'box',
      maxRunsPerStatus: 4,
      maxConcurrentRuns: 2,
    });
    expect(calls).toEqual([
      {
        method: 'createBoard',
        args: [
          scope,
          {
            name: 'Delivery',
            template: 'dev',
            description: 'Board',
            color: '#112233',
            icon: 'box',
            maxRunsPerStatus: 4,
            maxConcurrentRuns: 2,
          },
        ],
      },
    ]);
  });

  test('action update forwards only the provided fields and returns the board', async () => {
    const calls: BoardCall[] = [];
    const result = await boardTool(calls).execute(
      {
        action: 'update',
        boardId: 'board-2',
        name: 'Renamed',
        maxRunsPerStatus: 7,
        maxConcurrentRuns: null,
      },
      {} as never,
    );
    expect(result).toEqual({
      id: 'board-2',
      name: 'Renamed',
      maxRunsPerStatus: 7,
      maxConcurrentRuns: null,
    });
    expect(calls).toEqual([
      {
        method: 'updateBoard',
        args: [scope, 'board-2', { name: 'Renamed', maxRunsPerStatus: 7, maxConcurrentRuns: null }],
      },
    ]);
  });

  test('action unit_set forwards setting and clearing departmentId', async () => {
    const calls: BoardCall[] = [];
    const tool = boardTool(calls);
    expect(
      await tool.execute(
        { action: 'unit_set', boardId: 'board-3', departmentId: 'dept-1' },
        {} as never,
      ),
    ).toEqual({ id: 'board-3', departmentId: 'dept-1' });
    expect(
      await tool.execute(
        { action: 'unit_set', boardId: 'board-3', departmentId: null },
        {} as never,
      ),
    ).toEqual({ id: 'board-3', departmentId: null });
    expect(calls).toEqual([
      { method: 'updateBoard', args: [scope, 'board-3', { departmentId: 'dept-1' }] },
      { method: 'updateBoard', args: [scope, 'board-3', { departmentId: null }] },
    ]);
  });

  test('action archive defaults to archiving and archived=false restores', async () => {
    const calls: BoardCall[] = [];
    const tool = boardTool(calls);
    expect(await tool.execute({ action: 'archive', boardId: 'board-4' }, {} as never)).toEqual({
      id: 'board-4',
      status: 'archived',
    });
    expect(
      await tool.execute({ action: 'archive', boardId: 'board-4', archived: false }, {} as never),
    ).toEqual({ id: 'board-4', status: 'active' });
    expect(calls).toEqual([
      { method: 'setBoardArchive', args: [scope, 'board-4', true] },
      { method: 'setBoardArchive', args: [scope, 'board-4', false] },
    ]);
  });

  test('action delete requires confirm=true and returns deleted', async () => {
    const calls: BoardCall[] = [];
    const tool = boardTool(calls);
    expect(await tool.execute({ action: 'delete', boardId: 'board-5' }, {} as never)).toEqual({
      error: 'board action "delete" requires confirm=true',
    });
    expect(
      await tool.execute({ action: 'delete', boardId: 'board-5', confirm: false }, {} as never),
    ).toEqual({ error: 'board action "delete" requires confirm=true' });
    expect(calls).toHaveLength(0);
    expect(
      await tool.execute({ action: 'delete', boardId: 'board-5', confirm: true }, {} as never),
    ).toEqual({ deleted: true });
    expect(calls).toEqual([{ method: 'deleteBoard', args: [scope, 'board-5'] }]);
  });

  test('unknown action returns an error naming the valid actions', async () => {
    const calls: BoardCall[] = [];
    const result = (await boardTool(calls).execute(
      { action: 'destroy', boardId: 'board-6' },
      {} as never,
    )) as { error?: string };
    expect(result.error).toContain('unknown action: "destroy"');
    expect(result.error).toContain('create, update, archive, delete, unit_set');
    expect(calls).toHaveLength(0);
  });

  test('missing action-specific fields return actionable errors', async () => {
    const calls: BoardCall[] = [];
    const tool = boardTool(calls);
    const create = (await tool.execute({ action: 'create', name: 'Ops' }, {} as never)) as {
      error?: string;
    };
    expect(create.error).toContain('action "create" requires name');
    expect(create.error).toContain('dev, simple, crm, blank');
    const update = (await tool.execute({ action: 'update' }, {} as never)) as { error?: string };
    expect(update.error).toContain('action "update" requires boardId');
    expect(update.error).toContain('issue_board_list');
    const unit = (await tool.execute({ action: 'unit_set', boardId: 'board-1' }, {} as never)) as {
      error?: string;
    };
    expect(unit.error).toContain('action "unit_set" requires departmentId');
    expect(unit.error).toContain('org_directory');
    expect(calls).toHaveLength(0);
  });
});
