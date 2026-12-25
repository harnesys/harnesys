import { describe, expect, test } from 'bun:test';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { IssueTrackerPort } from '../../ports/issue-tracker.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
import { createBoardStatusTools } from './create-board-status-tools.ts';
import { issuesCapability } from './index.ts';

const scope: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  hostId: 'host-1',
  sourceIds: [],
  threadId: 'thread-1',
};

const OLD_NAMES = ['add', 'update', 'remove', 'reorder'].map((action) => `board_status_${action}`);

function toolOf(tools: ToolDefinition[], name: string): ToolDefinition {
  const found = tools.find((entry) => entry.name === name);
  if (!found) {
    throw new Error(`missing tool ${name}`);
  }
  return found;
}

interface StatusCall {
  method: string;
  args: unknown[];
}

function statusPort(calls: StatusCall[]): IssueTrackerPort {
  return {
    addBoardStatus: async (...args: unknown[]) => {
      calls.push({ method: 'addBoardStatus', args });
      return { board: { id: 'board-1' } };
    },
    updateBoardStatus: async (...args: unknown[]) => {
      calls.push({ method: 'updateBoardStatus', args });
      return { board: { id: 'board-2' } };
    },
    removeBoardStatus: async (...args: unknown[]) => {
      calls.push({ method: 'removeBoardStatus', args });
      return { board: { id: 'board-3' } };
    },
    reorderBoardStatuses: async (...args: unknown[]) => {
      calls.push({ method: 'reorderBoardStatuses', args });
      return { board: { id: 'board-4' } };
    },
  } as never;
}

function statusTool(calls: StatusCall[]): ToolDefinition {
  return toolOf(
    createBoardStatusTools({ issues: statusPort(calls), resolveScope: () => scope }),
    'board_status',
  );
}

describe('board_status action tool', () => {
  test('replaces the four status tools with one flat action schema in code and pack meta', () => {
    const tools = createBoardStatusTools({ issues: {} as never, resolveScope: () => scope });
    expect(tools.map((entry) => entry.name)).toEqual(['board_status']);
    const metaNames = issuesCapability.meta.tools.map((entry) => entry.name);
    expect(metaNames).toContain('board_status');
    for (const name of OLD_NAMES) {
      expect(metaNames).not.toContain(name);
    }
    const schema = tools[0]?.input as {
      properties: Record<string, { enum?: string[] }>;
      required?: string[];
    };
    expect(schema).not.toHaveProperty('oneOf');
    expect(schema.properties.action?.enum).toEqual(['add', 'update', 'remove', 'reorder']);
    expect(schema.required).toEqual(expect.arrayContaining(['action', 'boardId']));
    for (const field of ['statusKey', 'key', 'label', 'order', 'confirm']) {
      expect(schema.properties).toHaveProperty(field);
    }
  });

  test('action add forwards the column body and returns the updated board', async () => {
    const calls: StatusCall[] = [];
    const result = await statusTool(calls).execute(
      {
        action: 'add',
        boardId: 'board-1',
        key: 'in_review',
        label: 'In Review',
        category: 'started',
        order: 2,
        color: '#00ff00',
        isEntry: true,
        maxRunsPerStatus: null,
        maxConcurrentRuns: 3,
      },
      {} as never,
    );
    expect(result).toEqual({ board: { id: 'board-1' } });
    expect(calls).toEqual([
      {
        method: 'addBoardStatus',
        args: [
          scope,
          'board-1',
          {
            key: 'in_review',
            label: 'In Review',
            category: 'started',
            order: 2,
            color: '#00ff00',
            isEntry: true,
            maxRunsPerStatus: null,
            maxConcurrentRuns: 3,
          },
        ],
      },
    ]);
  });

  test('action update forwards only the provided fields and keeps the key immutable', async () => {
    const calls: StatusCall[] = [];
    const result = await statusTool(calls).execute(
      {
        action: 'update',
        boardId: 'board-2',
        statusKey: 'doing',
        label: 'Doing',
        order: 4,
        maxRunsPerStatus: null,
      },
      {} as never,
    );
    expect(result).toEqual({ board: { id: 'board-2' } });
    expect(calls).toEqual([
      {
        method: 'updateBoardStatus',
        args: [scope, 'board-2', 'doing', { label: 'Doing', order: 4, maxRunsPerStatus: null }],
      },
    ]);
  });

  test('action remove requires confirm=true and forwards the status key', async () => {
    const calls: StatusCall[] = [];
    const tool = statusTool(calls);
    const withoutConfirm = await tool.execute(
      { action: 'remove', boardId: 'board-3', statusKey: 'todo' },
      {} as never,
    );
    expect(withoutConfirm).toEqual({
      error: 'board_status action "remove" requires confirm=true',
    });
    expect(calls).toHaveLength(0);

    const result = await tool.execute(
      { action: 'remove', boardId: 'board-3', statusKey: 'todo', confirm: true },
      {} as never,
    );
    expect(result).toEqual({ board: { id: 'board-3' } });
    expect(calls).toEqual([{ method: 'removeBoardStatus', args: [scope, 'board-3', 'todo'] }]);
  });

  test('action reorder forwards the full status-key list', async () => {
    const calls: StatusCall[] = [];
    const result = await statusTool(calls).execute(
      { action: 'reorder', boardId: 'board-4', order: ['doing', 'todo'] },
      {} as never,
    );
    expect(result).toEqual({ board: { id: 'board-4' } });
    expect(calls).toEqual([
      {
        method: 'reorderBoardStatuses',
        args: [scope, 'board-4', ['doing', 'todo']],
      },
    ]);
  });

  test('unknown action returns an error naming the valid actions', async () => {
    const calls: StatusCall[] = [];
    const result = (await statusTool(calls).execute(
      { action: 'delete', boardId: 'board-1' },
      {} as never,
    )) as { error?: string };
    expect(result.error).toContain('unknown action: "delete"');
    expect(result.error).toContain('add, update, remove, reorder');
    expect(calls).toHaveLength(0);
  });

  test('rejects an order shape that does not match the action', async () => {
    const calls: StatusCall[] = [];
    const tool = statusTool(calls);
    const update = (await tool.execute(
      { action: 'update', boardId: 'board-1', statusKey: 'todo', order: ['todo', 'doing'] },
      {} as never,
    )) as { error?: string };
    expect(update.error).toContain('requires order to be a non-negative integer');
    const reorder = (await tool.execute(
      { action: 'reorder', boardId: 'board-1', order: 3 },
      {} as never,
    )) as { error?: string };
    expect(reorder.error).toContain('requires order to be an array of all current status keys');
    expect(calls).toHaveLength(0);
  });

  test('missing action-specific fields return actionable errors', async () => {
    const calls: StatusCall[] = [];
    const tool = statusTool(calls);
    const add = (await tool.execute(
      { action: 'add', boardId: 'board-1', key: 'review' },
      {} as never,
    )) as { error?: string };
    expect(add.error).toContain('action "add" requires label');
    expect(add.error).toContain('issue_board_list');
    const update = (await tool.execute({ action: 'update', boardId: 'board-1' }, {} as never)) as {
      error?: string;
    };
    expect(update.error).toContain('action "update" requires statusKey');
    expect(calls).toHaveLength(0);
  });
});
