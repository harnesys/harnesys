import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CapabilityDelta } from 'harnesys';
import type { AgentChangeInsert } from '../../domain/agent/agent-change.ts';
import { AgentChangeStoreAdapter } from './agent-change.store.adapter.ts';
import { AGENT_ORG_1, type AgentHarness, createAgentHarness } from './agent-registry.fixture.ts';

const AGENT = 'agent-1';
const T1 = '2026-01-01T00:00:00.000Z';
const T2 = '2026-01-02T00:00:00.000Z';
const T3 = '2026-01-03T00:00:00.000Z';

const EMPTY_DELTA: CapabilityDelta = {
  added: [],
  removed: [],
  directAdded: [],
  permissionsEscalated: [],
  skillsAdded: [],
  budgetExpanded: [],
  sourcesAdded: [],
  sourceLevelsUpgraded: [],
  secretsAdded: [],
  pluginsEnabled: [],
  mcpServersAdded: [],
  modeChanged: false,
};

function selfChange(
  overrides: Partial<AgentChangeInsert> & Pick<AgentChangeInsert, 'id'>,
): AgentChangeInsert {
  return {
    orgId: AGENT_ORG_1,
    agentId: AGENT,
    actorKind: 'agent',
    actorId: AGENT,
    runId: null,
    threadId: null,
    operation: 'update',
    status: 'applied',
    reason: 'self change',
    diff: {},
    capabilityDelta: EMPTY_DELTA,
    approvalId: null,
    expiresAt: null,
    requestedAt: T1,
    appliedAt: T1,
    revertedAt: null,
    ...overrides,
  };
}

const HOOK_TIMEOUT_MS = 20_000;

describe('AgentChangeStoreAdapter.lastSelfAppliedChange', () => {
  let home = '';
  let h: AgentHarness;
  let changes: AgentChangeStoreAdapter;

  async function insert(change: AgentChangeInsert): Promise<void> {
    await h.transactions.runInTransaction(AGENT_ORG_1, async () => {
      await changes.insert(AGENT_ORG_1, change);
    });
  }

  async function approve(id: string, at: string): Promise<void> {
    await h.transactions.runInTransaction(AGENT_ORG_1, async () => {
      await changes.transition(AGENT_ORG_1, id, 'pending_approval', 'applied', at);
    });
  }

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-agent-changes-'));
    h = createAgentHarness(home);
    changes = new AgentChangeStoreAdapter(h.provider);
  }, HOOK_TIMEOUT_MS);

  afterEach(() => {
    h.dispose();
    rmSync(home, { recursive: true, force: true });
  }, HOOK_TIMEOUT_MS);

  test('a pending change approved after an immediate self-change wins: ordering is by applied_at', async () => {
    await insert(
      selfChange({
        id: 'approved-later',
        status: 'pending_approval',
        requestedAt: T1,
        appliedAt: null,
        approvalId: 'approval-1',
      }),
    );
    await insert(selfChange({ id: 'immediate', requestedAt: T2, appliedAt: T2 }));
    await approve('approved-later', T3);

    const last = await changes.lastSelfAppliedChange(AGENT_ORG_1, AGENT);
    expect(last?.id).toBe('approved-later');
  });

  test('applied rows order by applied_at desc even when requested_at disagrees', async () => {
    await insert(selfChange({ id: 'early-request', requestedAt: T1, appliedAt: T3 }));
    await insert(selfChange({ id: 'late-request', requestedAt: T2, appliedAt: T2 }));

    const last = await changes.lastSelfAppliedChange(AGENT_ORG_1, AGENT);
    expect(last?.id).toBe('early-request');
  });

  test('applied_at ties fall back to id desc and non-applied or foreign rows never match', async () => {
    await insert(selfChange({ id: 'zz-tie', requestedAt: T1, appliedAt: T2 }));
    await insert(selfChange({ id: 'aa-tie', requestedAt: T2, appliedAt: T2 }));
    await insert(
      selfChange({
        id: 'foreign-actor',
        status: 'pending_approval',
        actorKind: 'user',
        actorId: 'user-1',
        requestedAt: T3,
        appliedAt: null,
      }),
    );
    await insert(selfChange({ id: 'other-agent', agentId: 'agent-2', requestedAt: T3 }));

    const last = await changes.lastSelfAppliedChange(AGENT_ORG_1, AGENT);
    expect(last?.id).toBe('zz-tie');
  });

  test('the stored capability delta roundtrips without extra keys', async () => {
    await insert(
      selfChange({
        id: 'delta-row',
        capabilityDelta: { ...EMPTY_DELTA, added: ['b'], removed: ['a'], modeChanged: true },
      }),
    );

    const row = await changes.get(AGENT_ORG_1, 'delta-row');
    expect(row?.capabilityDelta).toEqual({
      ...EMPTY_DELTA,
      added: ['b'],
      removed: ['a'],
      modeChanged: true,
    });
  });
});
