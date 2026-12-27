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
  test('shows the whole plan as titles and statuses without descriptions or caps', async () => {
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
    expect(text).toContain('- [completed] id:item-00 order:0 title:"Task number 0"');
    expect(text).toContain('- [in_progress] id:item-05 order:5 title:"Task number 5"');
    expect(text).toContain('- [pending] id:item-29 order:29 title:"Task number 29"');
    expect(text).toContain('Next task: id:item-05 "Task number 5"');
    expect(text).not.toContain('Detailed description');
    expect(text).not.toContain('more open tasks');
    expect(text).not.toContain('tasks hidden');
  });

  test('small plans show every item title with status and omit descriptions', async () => {
    const text = await activePlanNotes(SMALL);
    expect(text).toContain(
      '- [in_progress] id:aaaaaaaa-1111-4111-8111-111111111111 order:0 title:"First"',
    );
    expect(text).toContain(
      '- [pending] id:bbbbbbbb-2222-4222-8222-222222222222 order:1 title:"Second"',
    );
    expect(text).toContain('Next task: id:aaaaaaaa-1111-4111-8111-111111111111 "First"');
    expect(text).toContain('Call plan action "get" for item descriptions and details.');
    expect(text).not.toContain('Do the first thing');
    expect(text).not.toContain('Do the second thing');
  });
});
