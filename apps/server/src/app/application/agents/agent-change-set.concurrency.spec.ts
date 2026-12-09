import { describe, expect, test } from 'bun:test';
import { CONTEXT, harness, ORG, targetAgent } from './agent-change-set.fixture.ts';

describe('AgentChangeSetService target freshness', () => {
  test('a second concurrent self-change classifies against the target reloaded inside the transaction', async () => {
    const h = harness();
    await h.service.request(CONTEXT, {
      agentId: 'agent-1',
      changes: { modeId: 'narrow' },
      reason: 'focus down',
    });
    h.transactions.onEnter = async () => {
      await h.agents.update(ORG, 'agent-1', { defaultModeId: 'other' });
    };
    const undo = await h.service.request(CONTEXT, {
      agentId: 'agent-1',
      changes: { modeId: null },
      reason: 'undo the narrowing',
    });
    expect(undo.status).toBe('pending_approval');
    expect(undo.effectiveFrom).toBe('after-approval');
    expect(h.approvals.drafts).toHaveLength(1);
    expect(h.changes.rows[1]?.diff.defaultModeId).toEqual({ before: 'other', after: null });
    expect((await h.agents.findById(ORG, 'agent-1'))?.defaultModeId).toBe('other');
  });

  test('a self-change disabled while the request is in flight is refused on the reloaded target', async () => {
    const h = harness();
    h.transactions.onEnter = async () => {
      const row = (await h.agents.findById(ORG, 'agent-1')) ?? targetAgent();
      await h.agents.update(ORG, 'agent-1', {
        config: { ...row.config, selfAdministrationEnabled: false },
      });
    };
    await expect(
      h.service.request(CONTEXT, {
        agentId: 'agent-1',
        changes: { modeId: 'narrow' },
        reason: 'focus down',
      }),
    ).rejects.toThrow(
      'self-administration is disabled for this agent; enable it in the agent settings to change its own capabilities through agent_change_set',
    );
    expect(h.changes.rows).toHaveLength(0);
    expect(h.approvals.drafts).toHaveLength(0);
  });
});
