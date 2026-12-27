import { describe, expect, test } from 'bun:test';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { PlanItemUpdateInput, PlanPort, PlanSnapshot } from '../../ports/plan.ts';
import type { ToolContext, ToolDefinition } from '../../ports/tools.ts';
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
  overview: 'Update statuses',
  items: [
    {
      id: 'item-0',
      order: 0,
      title: 'First',
      description: 'Do the first thing',
      status: 'in_progress',
      subagentRole: null,
      resultNote: 'old note',
    },
  ],
};

function capturedTool(calls: PlanItemUpdateInput[][]): ToolDefinition {
  const port: PlanPort = {
    save: async () => PLAN,
    updateItems: async (_scope, input) => {
      calls.push(input.updates);
      const byId = new Map(input.updates.map((update) => [update.itemId, update]));
      return {
        ...PLAN,
        items: PLAN.items.map((item) => {
          const update = byId.get(item.id);
          if (!update) {
            return item;
          }
          return {
            ...item,
            status: update.status,
            resultNote: update.resultNote ?? item.resultNote,
          };
        }),
      };
    },
    get: async () => PLAN,
    delete: async () => ({ deleted: true }),
  };
  const created = planCapability.create({ ports: { plan: port }, spec: {}, scope: SCOPE });
  const tool = created.tools?.find((entry) => entry.name === 'plan');
  if (!tool) {
    throw new Error('missing plan tool');
  }
  return tool;
}

describe('plan item_update status contract', () => {
  test('resultNote alone updates the note while keeping the current status', async () => {
    const calls: PlanItemUpdateInput[][] = [];
    const tool = capturedTool(calls);
    const single = await tool.execute(
      { action: 'item_update', itemId: '0', resultNote: 'checked' },
      CONTEXT,
    );
    expect(single).toMatchObject({ ok: true, status: 'in_progress' });
    expect(calls[0]?.[0]).toEqual({
      itemId: 'item-0',
      status: 'in_progress',
      resultNote: 'checked',
    });
    const batch = await tool.execute(
      {
        action: 'item_update',
        items: [{ itemId: '0', resultNote: 'checked again' }],
      },
      CONTEXT,
    );
    expect(batch).toMatchObject({ ok: true, updated: 1 });
    expect(calls[1]?.[0]).toEqual({
      itemId: 'item-0',
      status: 'in_progress',
      resultNote: 'checked again',
    });
  });

  test('missing both status and resultNote fails with a clean message, not "undefined"', async () => {
    const calls: PlanItemUpdateInput[][] = [];
    const tool = capturedTool(calls);
    const single = (await tool.execute({ action: 'item_update', itemId: '0' }, CONTEXT)) as {
      error: string;
    };
    expect(single.error).toContain('Plan item status is required');
    expect(single.error).not.toContain('undefined');
    const batch = (await tool.execute(
      { action: 'item_update', items: [{ itemId: '0' }] },
      CONTEXT,
    )) as { ok: boolean; failed: Array<{ error: string }> };
    expect(batch.ok).toBe(false);
    expect(batch.failed[0]?.error).toContain('Plan item status is required');
    expect(batch.failed[0]?.error).not.toContain('undefined');
    expect(calls).toHaveLength(0);
  });
});
