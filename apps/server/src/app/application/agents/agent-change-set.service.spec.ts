import { describe, expect, test } from 'bun:test';
import { APPLIED_NOTE, CONTEXT, harness, ORG, PENDING_NOTE } from './agent-change-set.fixture.ts';

describe('AgentChangeSetService effectiveFrom', () => {
  test('applied self-narrow reports next-run and never claims the current run', async () => {
    const h = harness();
    const result = await h.service.request(CONTEXT, {
      agentId: 'agent-1',
      changes: { modeId: 'narrow' },
      reason: 'focus down',
    });
    expect(result.status).toBe('applied');
    expect(result.effectiveFrom).toBe('next-run');
    expect(result.note).toBe(APPLIED_NOTE);
    expect(h.approvals.drafts).toHaveLength(0);
  });

  test('pending self-expansion reports after-approval', async () => {
    const h = harness();
    const result = await h.service.request(CONTEXT, {
      agentId: 'agent-1',
      changes: { modeId: 'wide' },
      reason: 'need more',
    });
    expect(result.status).toBe('pending_approval');
    expect(result.effectiveFrom).toBe('after-approval');
    expect(result.note).toBe(PENDING_NOTE);
    expect(result.approvalId).toBe('approval-1');
    expect(h.changes.rows.some((row) => row.status === 'pending_approval')).toBe(true);
  });
});

describe('AgentChangeSetService self-revert fast path', () => {
  test('an exact undo of the last self-applied change applies without approval and names the change in the note', async () => {
    const h = harness();
    const narrow = await h.service.request(CONTEXT, {
      agentId: 'agent-1',
      changes: { modeId: 'narrow' },
      reason: 'focus down',
    });
    const undo = await h.service.request(CONTEXT, {
      agentId: 'agent-1',
      changes: { modeId: null },
      reason: 'undo the narrowing',
    });
    expect(undo.status).toBe('applied');
    expect(undo.effectiveFrom).toBe('next-run');
    expect(undo.note).toBe(`reverts change ${narrow.changeId}; ${APPLIED_NOTE}`);
    expect(h.approvals.drafts).toHaveLength(0);
    expect(h.changes.rows.every((row) => row.status === 'applied')).toBe(true);
    expect(h.changes.rows[1]?.diff.defaultModeId).toEqual({ before: 'narrow', after: null });
    expect(await h.agents.findById(ORG, 'agent-1')).toMatchObject({ defaultModeId: null });
  });

  test('a foreign edit after the narrowing puts the undo back behind approval', async () => {
    const h = harness();
    await h.service.request(CONTEXT, {
      agentId: 'agent-1',
      changes: { modeId: 'narrow' },
      reason: 'focus down',
    });
    await h.agents.update(ORG, 'agent-1', { defaultModeId: 'other' });
    const undo = await h.service.request(CONTEXT, {
      agentId: 'agent-1',
      changes: { modeId: null },
      reason: 'undo the narrowing',
    });
    expect(undo.status).toBe('pending_approval');
    expect(undo.effectiveFrom).toBe('after-approval');
    expect(h.approvals.drafts).toHaveLength(1);
    expect(h.changes.rows[1]?.diff.defaultModeId).toEqual({ before: 'other', after: null });
    expect(h.changes.rows[1]?.status).toBe('pending_approval');
  });
});

const noOpInput = {
  agentId: 'agent-1',
  changes: { modeId: null },
  reason: 'get my tools back',
};

describe('AgentChangeSetService no-op change set message', () => {
  test('names the thread mode binding when the thread binds a run mode', async () => {
    const h = harness(async () => 'focused');
    await expect(h.service.request(CONTEXT, noOpInput)).rejects.toThrow(
      'your agent-level mode is already none; this thread binds mode "focused" via thread settings — change it in the thread, not via agent_change_set',
    );
  });

  test('falls back to the stored-mode hint without a thread binding', async () => {
    await expect(harness(async () => null).service.request(CONTEXT, noOpInput)).rejects.toThrow(
      "agent change set does not modify the agent (changes.modeId equals the agent's stored mode)",
    );
    await expect(harness().service.request(CONTEXT, noOpInput)).rejects.toThrow(
      "agent change set does not modify the agent (changes.modeId equals the agent's stored mode)",
    );
  });
});
