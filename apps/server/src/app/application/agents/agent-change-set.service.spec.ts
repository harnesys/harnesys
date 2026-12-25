import { describe, expect, test } from 'bun:test';
import {
  APPLIED_NOTE,
  CONTEXT,
  harness,
  ORG,
  PENDING_NOTE,
  threadsWithMode,
} from './agent-change-set.fixture.ts';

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

describe('AgentChangeSetService per-action permissions', () => {
  test('persists per-action permission keys in the change-set diff', async () => {
    const h = harness();
    const permissions = {
      'tool:shell': 'ask' as const,
      'tool:terminal:read': 'allow' as const,
      'tool:terminal:spawn': 'deny' as const,
    };
    const result = await h.service.request(CONTEXT, {
      agentId: 'agent-1',
      changes: { permissions },
      reason: 'allow read-only terminal actions',
    });
    expect(result.status).toBe('applied');
    expect(result.diff.permissionsJson?.after).toEqual(permissions);
    const stored = await h.agents.findById(ORG, 'agent-1');
    expect(stored?.config.permissionsJson).toEqual(permissions);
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
    const h = harness(threadsWithMode('focused'));
    await expect(h.service.request(CONTEXT, noOpInput)).rejects.toThrow(
      'your agent-level mode is already none; this thread binds mode "focused" via thread settings — switch the thread mode with modes action "switch", not via agent_change_set',
    );
  });

  test('falls back to the stored-mode hint without a thread binding', async () => {
    await expect(
      harness(threadsWithMode(null)).service.request(CONTEXT, noOpInput),
    ).rejects.toThrow(
      "agent change set does not modify the agent (changes.modeId equals the agent's stored mode)",
    );
    await expect(harness().service.request(CONTEXT, noOpInput)).rejects.toThrow(
      "agent change set does not modify the agent (changes.modeId equals the agent's stored mode)",
    );
  });
});

function setDefaultMode(h: ReturnType<typeof harness>, modeId: string | null): void {
  const row = h.agents.rows[0];
  if (row === undefined) {
    throw new Error('fixture agent is missing');
  }
  h.agents.rows[0] = { ...row, defaultModeId: modeId };
}

describe('AgentChangeSetService local modes and defaultModeId', () => {
  test('rejects changes.modes that removes the current local default without a new modeId', async () => {
    const h = harness();
    setDefaultMode(h, 'narrow');
    await expect(
      h.service.request(CONTEXT, {
        agentId: 'agent-1',
        changes: { modes: [{ id: 'other', name: 'Other' }] },
        reason: 'drop narrow',
      }),
    ).rejects.toThrow('change removes default mode "narrow"; pass modeId: null or another mode');
    expect(h.changes.rows).toHaveLength(0);
  });

  test('allows removing a non-default local mode', async () => {
    const h = harness();
    setDefaultMode(h, 'narrow');
    const result = await h.service.request(CONTEXT, {
      agentId: 'agent-1',
      changes: {
        modes: [
          { id: 'narrow', name: 'Narrow' },
          { id: 'wide', name: 'Wide' },
        ],
      },
      reason: 'drop other',
    });
    expect(result.status).toBe('applied');
    expect(result.diff.modesJson).toBeDefined();
    const stored = await h.agents.findById(ORG, 'agent-1');
    expect(stored?.config.modesJson).toEqual([
      { id: 'narrow', name: 'Narrow' },
      { id: 'wide', name: 'Wide' },
    ]);
    expect(stored?.defaultModeId).toBe('narrow');
  });

  test('allows adding a new local mode and binding it as default in one change-set', async () => {
    const h = harness();
    const result = await h.service.request(CONTEXT, {
      agentId: 'agent-1',
      changes: {
        modes: [{ id: 'fresh', name: 'Fresh' }],
        modeId: 'fresh',
      },
      reason: 'new default mode',
    });
    expect(result.status).toBe('applied');
    expect(result.diff.modesJson).toBeDefined();
    expect(result.diff.defaultModeId).toEqual({ before: null, after: 'fresh' });
    const stored = await h.agents.findById(ORG, 'agent-1');
    expect(stored?.defaultModeId).toBe('fresh');
    expect(stored?.config.modesJson).toEqual([{ id: 'fresh', name: 'Fresh' }]);
  });

  test('allows clearing local modes together with explicit modeId:null', async () => {
    const h = harness();
    setDefaultMode(h, 'wide');
    const result = await h.service.request(CONTEXT, {
      agentId: 'agent-1',
      changes: { modes: null, modeId: null },
      reason: 'remove local modes',
    });
    expect(result.status).toBe('applied');
    expect(result.diff.defaultModeId).toEqual({ before: 'wide', after: null });
    expect(result.diff.modesJson).toBeDefined();
    const stored = await h.agents.findById(ORG, 'agent-1');
    expect(stored?.defaultModeId).toBeNull();
    expect(stored?.config.modesJson).toBeUndefined();
  });

  test('does not treat an org preset defaultModeId as removed local mode', async () => {
    const h = harness();
    setDefaultMode(h, 'org-preset-mode');
    const result = await h.service.request(CONTEXT, {
      agentId: 'agent-1',
      changes: { modes: [{ id: 'other', name: 'Other' }] },
      reason: 'replace local modes',
    });
    expect(result.status).toBe('applied');
    expect(result.diff.defaultModeId).toBeUndefined();
    const stored = await h.agents.findById(ORG, 'agent-1');
    expect(stored?.defaultModeId).toBe('org-preset-mode');
  });
});

describe('AgentChangeSetService thread mode switch', () => {
  test('parks the run and records the binding change for owner approval', async () => {
    const h = harness(threadsWithMode('narrow'));
    const result = await h.service.requestThreadMode(CONTEXT, {
      modeId: 'wide',
      reason: 'need the delegation tools',
    });
    expect(result.status).toBe('pending_approval');
    expect(result.effectiveFrom).toBe('after-approval');
    expect(result.diff.runMode).toEqual({ before: 'narrow', after: 'wide' });
    expect(result.capabilityDelta.added).toEqual(['b', 'c']);
    expect(h.changes.rows[0]?.operation).toBe('thread_mode');
    expect(h.changes.rows[0]?.status).toBe('pending_approval');
    expect(h.approvals.drafts[0]?.question).toContain(
      'requests switching this thread to mode "wide"',
    );
  });

  test('rejects a mode the agent does not store', async () => {
    const h = harness(threadsWithMode('narrow'));
    await expect(
      h.service.requestThreadMode(CONTEXT, { modeId: 'ghost', reason: 'try it' }),
    ).rejects.toThrow('is not a local mode');
    expect(h.changes.rows).toHaveLength(0);
  });

  test('rejects a switch without a thread', async () => {
    const h = harness(threadsWithMode('narrow'));
    await expect(
      h.service.requestThreadMode(
        { ...CONTEXT, threadId: null },
        { modeId: 'wide', reason: 'try it' },
      ),
    ).rejects.toThrow('needs an active thread');
  });
});

describe('AgentChangeSetService mode exposure persistence', () => {
  test('stores exposure and exposureDefault from changes.modes', async () => {
    const h = harness();
    const result = await h.service.request(CONTEXT, {
      agentId: 'agent-1',
      changes: {
        modes: [
          {
            id: 'focused',
            name: 'Focused',
            exposure: { a: 'direct' },
            exposureDefault: 'deferred',
          },
        ],
      },
      reason: 'configure exposure',
    });
    expect(result.status).toBe('applied');
    const stored = await h.agents.findById(ORG, 'agent-1');
    expect(stored?.config.modesJson).toEqual([
      {
        id: 'focused',
        name: 'Focused',
        exposure: { a: 'direct' },
        exposureDefault: 'deferred',
      },
    ]);
  });

  test('round-trips tool-level and per-action mode permissions', async () => {
    const h = harness();
    const permissions = {
      'tool:write_file': 'allow' as const,
      'tool:shell:read': 'ask' as const,
      'tool:automation_action:rotate_secret': 'deny' as const,
    };
    const result = await h.service.request(CONTEXT, {
      agentId: 'agent-1',
      changes: {
        modes: [{ id: 'focused', name: 'Focused', permissions }],
      },
      reason: 'configure tool policies',
    });
    expect(result.status).toBe('applied');
    const stored = await h.agents.findById(ORG, 'agent-1');
    expect(stored?.config.modesJson).toEqual([{ id: 'focused', name: 'Focused', permissions }]);
  });

  test('rejects legacy operation keys in local mode permissions', async () => {
    const h = harness();
    await expect(
      h.service.request(CONTEXT, {
        agentId: 'agent-1',
        changes: {
          modes: [{ id: 'focused', name: 'Focused', permissions: { 'fs.write': 'allow' } }],
        },
        reason: 'legacy key',
      }),
    ).rejects.toThrow('is not a tool policy key');
  });
});
