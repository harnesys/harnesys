import { describe, expect, test } from 'bun:test';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { PlanPort, PlanSnapshot } from '../../ports/plan.ts';
import { planCapability } from './index.ts';

const SCOPE: CapabilityScope = {
  orgId: 'org-1',
  agentId: 'agent-1',
  sourceIds: [],
  threadId: 'thread-1',
};

const SMALL: PlanSnapshot = {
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
      subagentRole: null,
      resultNote: null,
    },
  ],
};

async function activePlanNotes(plan: PlanSnapshot): Promise<string> {
  const port: PlanPort = {
    save: async () => plan,
    updateItems: async () => plan,
    get: async () => plan,
    delete: async () => ({ deleted: true }),
  };
  const created = planCapability.create({ ports: { plan: port }, spec: {}, scope: SCOPE });
  const raw = created.notes;
  const providers = [];
  if (Array.isArray(raw)) {
    providers.push(...raw);
  } else if (raw !== undefined) {
    providers.push(raw);
  }
  const notes = await providers[0]?.({
    agentId: 'agent-1',
    runId: 'run-1',
    sessionId: 'thread-1',
    nodeId: 'think',
    steps: 0,
    state: {},
  });
  return notes?.[0]?.text ?? '';
}

describe('active plan note rendering', () => {
  test('collapses completed tasks and caps large open task lists without losing the next task', async () => {
    type Status = 'completed' | 'in_progress' | 'pending';
    const items = Array.from({ length: 30 }, (_, index) => {
      let status: Status = 'pending';
      if (index < 5) {
        status = 'completed';
      } else if (index === 5) {
        status = 'in_progress';
      }
      return {
        id: `item-${index.toString().padStart(2, '0')}`,
        order: index,
        title: `Task number ${index}`,
        description: `Detailed description for task ${index} `.repeat(8),
        status,
        subagentRole: null,
        resultNote: null,
      };
    });
    const text = await activePlanNotes({ ...SMALL, id: 'large-plan', items });
    expect(text).toContain(
      'Next task: id:item-05 "Task number 5" — Detailed description for task 5',
    );
    expect(text).toContain('5 completed/cancelled tasks hidden');
    expect(text).toContain('… +13 more open tasks');
    expect(text).toContain('id:item-16');
    expect(text).not.toContain('id:item-17');
    expect(text.length).toBeLessThan(4000);
  });

  test('small plans keep active and pending items visible with compact instructions', async () => {
    const text = await activePlanNotes(SMALL);
    expect(text).toContain('- [in_progress] id:aaaaaaaa-1111-4111-8111-111111111111 order:0');
    expect(text).toContain('- [pending] id:bbbbbbbb-2222-4222-8222-222222222222 order:1');
    expect(text).toContain('Next task: id:aaaaaaaa-1111-4111-8111-111111111111 "First"');
    expect(text).not.toContain('more open tasks');
    expect(text).not.toContain('completed/cancelled tasks hidden');
  });
});
