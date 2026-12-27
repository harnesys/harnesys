import { describe, expect, test } from 'bun:test';
import { isSandboxDeniedStateCall } from '../../constants.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  PlanItemUpdateInput,
  PlanPort,
  PlanSaveItemInput,
  PlanSnapshot,
} from '../../ports/plan.ts';
import { type ToolContext, type ToolDefinition, toolSideEffectFor } from '../../ports/tools.ts';
import { planCapability } from './index.ts';

const SCOPE: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  sourceIds: [],
  threadId: 'thread-1',
};

const CONTEXT = {} as ToolContext;

const PLAN: PlanSnapshot = {
  id: 'plan-1',
  status: 'in_progress',
  overview: 'Merge plan tools',
  items: [
    {
      id: 'aaaaaaaa-1111-4111-8111-111111111111',
      order: 0,
      title: 'First',
      description: 'Do the first thing',
      status: 'in_progress',
      subagentRole: null,
      resultNote: null,
    },
    {
      id: 'bbbbbbbb-2222-4222-8222-222222222222',
      order: 1,
      title: 'Second',
      description: 'Do the second thing',
      status: 'pending',
      subagentRole: 'coder',
      resultNote: null,
    },
  ],
};

function makePort(overrides: Partial<PlanPort> = {}): PlanPort {
  return {
    save: async () => PLAN,
    updateItems: async () => PLAN,
    get: async () => PLAN,
    delete: async () => ({ deleted: true }),
    ...overrides,
  };
}

function toolOf(plan: PlanPort, name = 'plan'): ToolDefinition {
  const created = planCapability.create({
    ports: { plan },
    spec: {},
    scope: SCOPE,
  });
  const found = created.tools?.find((entry) => entry.name === name);
  if (found === undefined) {
    throw new Error(`tool ${name} was not created`);
  }
  return found;
}

describe('plan pack tool', () => {
  test('declares one merged tool and per-action side effects', () => {
    expect(planCapability.meta.tools.map((entry) => entry.name)).toEqual(['plan']);
    const tool = toolOf(makePort());
    expect(tool.sideEffect).toBe('write');
    expect(toolSideEffectFor(tool, { action: 'get' })).toBe('read');
    expect(toolSideEffectFor(tool, { action: 'save' })).toBe('write');
    expect(toolSideEffectFor(tool, { action: 'item_update' })).toBe('write');
    expect(toolSideEffectFor(tool, { action: 'delete' })).toBe('write');
    expect(toolSideEffectFor(tool, { action: 'unknown' })).toBe('write');
  });

  test('action save forwards overview and items and returns the saved summary', async () => {
    let saved: { overview: string; items: PlanSaveItemInput[] } | undefined;
    const created: PlanSnapshot = {
      ...PLAN,
      id: 'plan-2',
      status: 'draft',
      overview: 'Fresh plan',
      items: [
        {
          id: 'aaaaaaaa-1111-4111-8111-111111111111',
          order: 0,
          title: 'First',
          description: 'Do the first thing',
          status: 'pending',
          subagentRole: 'explore',
          resultNote: null,
        },
      ],
    };
    const tool = toolOf(
      makePort({
        save: async (_scope, input) => {
          saved = input;
          return created;
        },
      }),
    );
    const result = await tool.execute(
      {
        action: 'save',
        overview: 'Fresh plan',
        items: [{ title: 'First', description: 'Do it', subagentRole: 'explore' }],
      },
      CONTEXT,
    );
    expect(saved).toEqual({
      overview: 'Fresh plan',
      items: [{ title: 'First', description: 'Do it', subagentRole: 'explore' }],
    });
    expect(result).toEqual({
      ok: true,
      planId: 'plan-2',
      totalItems: 1,
      status: 'draft',
      items: [{ id: created.items[0]?.id, order: 0, title: 'First' }],
      message: 'Plan with 1 tasks saved to database and rendered in Inspector.',
    });
  });

  test('action save validates overview and task items', async () => {
    const tool = toolOf(makePort());
    const missingOverview = (await tool.execute(
      { action: 'save', items: [{ title: 'First', description: 'Do it' }] },
      CONTEXT,
    )) as { error: string };
    expect(missingOverview.error).toContain('overview');
    const missingItems = (await tool.execute(
      { action: 'save', overview: 'Plan', items: [] },
      CONTEXT,
    )) as {
      error: string;
    };
    expect(missingItems.error).toContain('items');
    const badItem = (await tool.execute(
      { action: 'save', overview: 'Plan', items: [{ title: 'First' }] },
      CONTEXT,
    )) as { error: string };
    expect(badItem.error).toContain('items[0]');
    expect(badItem.error).toContain('title and description');
  });

  test('action save accepts a free-form agent/subagent name as subagentRole', async () => {
    let saved: { items: PlanSaveItemInput[] } | undefined;
    const tool = toolOf(
      makePort({
        save: async (_scope, input) => {
          saved = { items: input.items };
          return PLAN;
        },
      }),
    );
    const result = await tool.execute(
      {
        action: 'save',
        overview: 'Delegated plan',
        items: [
          { title: 'Review', description: 'Review the patch', subagentRole: '  Reviewer Bot  ' },
          { title: 'Code', description: 'Implement it', subagentRole: 'coder' },
        ],
      },
      CONTEXT,
    );
    expect(result).toMatchObject({ ok: true });
    expect(saved?.items.map((item) => item.subagentRole)).toEqual(['Reviewer Bot', 'coder']);
    const empty = (await tool.execute(
      {
        action: 'save',
        overview: 'Bad role',
        items: [{ title: 'Task', description: 'Do it', subagentRole: '   ' }],
      },
      CONTEXT,
    )) as { error: string };
    expect(empty.error).toContain('subagentRole must be a non-empty string');
  });

  test('action get returns the plan or the inactive shape', async () => {
    let current: PlanSnapshot | null = PLAN;
    const tool = toolOf(makePort({ get: async () => current }));
    const active = await tool.execute({ action: 'get' }, CONTEXT);
    expect(active).toEqual({
      active: true,
      planId: 'plan-1',
      status: 'in_progress',
      overview: 'Merge plan tools',
      items: PLAN.items.map((item) => ({
        id: item.id,
        order: item.order,
        title: item.title,
        description: item.description,
        status: item.status,
        subagentRole: item.subagentRole,
        resultNote: item.resultNote,
      })),
    });
    current = null;
    expect(await tool.execute({ action: 'get' }, CONTEXT)).toEqual({ active: false, plan: null });
  });

  test('action item_update resolves a single item and rejects mixed forms', async () => {
    const calls: Array<{ planId: string; updates: PlanItemUpdateInput[] }> = [];
    const updated: PlanSnapshot = {
      ...PLAN,
      items: PLAN.items.map((item) =>
        item.order === 1 ? { ...item, status: 'completed', resultNote: 'done' } : item,
      ),
    };
    const tool = toolOf(
      makePort({
        updateItems: async (_scope, input) => {
          calls.push(input);
          return updated;
        },
      }),
    );
    const result = await tool.execute(
      { action: 'item_update', itemId: '1', status: 'completed', resultNote: 'done' },
      CONTEXT,
    );
    expect(calls).toEqual([
      {
        planId: 'plan-1',
        updates: [
          {
            itemId: 'bbbbbbbb-2222-4222-8222-222222222222',
            status: 'completed',
            resultNote: 'done',
          },
        ],
      },
    ]);
    expect(result).toEqual({
      ok: true,
      itemId: 'bbbbbbbb-2222-4222-8222-222222222222',
      status: 'completed',
      planStatus: 'in_progress',
    });
    const mixed = (await tool.execute(
      {
        action: 'item_update',
        itemId: '1',
        status: 'completed',
        items: [{ itemId: '1', status: 'completed' }],
      },
      CONTEXT,
    )) as { error: string };
    expect(mixed.error).toBe('Provide either itemId/status or items, not both');
  });

  test('action item_update batch writes valid entries and reports failures', async () => {
    const calls: Array<{ planId: string; updates: PlanItemUpdateInput[] }> = [];
    const updated: PlanSnapshot = {
      ...PLAN,
      status: 'completed',
      items: PLAN.items.map((item) => ({ ...item, status: 'completed' })),
    };
    const tool = toolOf(
      makePort({
        updateItems: async (_scope, input) => {
          calls.push(input);
          return updated;
        },
      }),
    );
    const result = await tool.execute(
      {
        action: 'item_update',
        items: [
          { itemId: 'aaaaaaaa', status: 'completed' },
          { itemId: '2', status: 'bogus' },
        ],
      },
      CONTEXT,
    );
    expect(calls).toEqual([
      {
        planId: 'plan-1',
        updates: [{ itemId: 'aaaaaaaa-1111-4111-8111-111111111111', status: 'completed' }],
      },
    ]);
    expect(result).toMatchObject({
      ok: true,
      updated: 1,
      planStatus: 'completed',
    });
    const failed = (result as { failed: Array<{ itemId: string; error: string }> }).failed;
    expect(failed).toHaveLength(1);
    expect(failed[0]?.itemId).toBe('2');
    expect(failed[0]?.error).toContain('Unknown plan item status "bogus"');
    expect(failed[0]?.error).toContain('pending, in_progress, completed, failed, cancelled');
  });

  test('action delete reports whether a plan was removed', async () => {
    let deleted = true;
    const tool = toolOf(makePort({ delete: async () => ({ deleted }) }));
    expect(await tool.execute({ action: 'delete' }, CONTEXT)).toEqual({
      ok: true,
      deleted: true,
      message: 'Plan deleted.',
    });
    deleted = false;
    expect(await tool.execute({ action: 'delete' }, CONTEXT)).toEqual({
      ok: true,
      deleted: false,
      message: 'No active plan found for this thread.',
    });
  });

  test('unknown action lists valid actions and sandbox denies only plan writes', async () => {
    const tool = toolOf(makePort());
    const result = (await tool.execute({ action: 'archive' }, CONTEXT)) as { error: string };
    expect(result.error).toContain('unknown action');
    expect(result.error).toContain('archive');
    expect(result.error).toContain('save, get, delete, item_update');
    expect(isSandboxDeniedStateCall('plan', { action: 'get' })).toBe(false);
    expect(isSandboxDeniedStateCall('plan', { action: 'save' })).toBe(true);
    expect(isSandboxDeniedStateCall('plan', { action: 'item_update' })).toBe(true);
    expect(isSandboxDeniedStateCall('plan', { action: 'delete' })).toBe(true);
  });
});
