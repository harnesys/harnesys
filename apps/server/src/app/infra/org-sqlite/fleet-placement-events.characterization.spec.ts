import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import {
  type FleetHarness,
  fleetPostgresHarness,
  fleetSqliteHarness,
  placementRow,
  RUN_POSTGRES,
  tempFleetHome,
} from './fleet-adapters.fixture.ts';
import { PendingPlacementAdapter } from './pending-placement.adapter.ts';
import { PendingRunEventAdapter } from './pending-run-event.adapter.ts';

const HOME = tempFleetHome('placement-events');
const NOW = '2026-12-02T00:00:00.000Z';
const LATER = '2026-12-02T00:05:00.000Z';

function event(input: { orgId: string; runId: string; seq: number; epoch?: number }) {
  return {
    runId: input.runId,
    leaseEpoch: input.epoch ?? 1,
    seq: input.seq,
    attribution: { startedByUserId: 'user-1', via: 'direct' as const, onNodeId: 'node-1' },
    payloadJson: JSON.stringify({ type: 'text-delta', seq: input.seq, text: `e${input.seq}` }),
    createdAt: NOW,
  };
}

function placementEventsSuite(createHarness: () => FleetHarness): void {
  let harness: FleetHarness;
  let placements: PendingPlacementAdapter;
  let events: PendingRunEventAdapter;
  const orgIds: string[] = [];

  async function org(label: string): Promise<string> {
    const orgId = await harness.createOrg(label);
    orgIds.push(orgId);
    return orgId;
  }

  beforeAll(() => {
    harness = createHarness();
    bindOrgTransactions(new OrgTransactionStore(harness.provider, harness.logger));
    placements = new PendingPlacementAdapter(harness.provider);
    events = new PendingRunEventAdapter(harness.provider);
  });

  afterAll(async () => {
    unbindOrgTransactions();
    await harness.cleanup(orgIds);
  });

  test('placements upsert, list and update reason while preserving a claim', async () => {
    const orgId = await org('placements');
    const saved = await placements.upsert(placementRow({ orgId, runId: 'run-1' }));
    expect(saved.runId).toBe('run-1');
    expect(saved.payload).toEqual({ agentId: 'agent-1', text: 'hello' });

    const claimed = await placements.claim(orgId, 'run-1', 'owner-1', NOW, LATER);
    expect(claimed).toBe(true);
    await placements.updateReason(orgId, 'run-1', {
      lastReason: 'still waiting',
      attempt: 2,
      configRevision: 4,
      lastCandidatesJson: '[{"nodeId":"node-1"}]',
    });
    const afterUpdate = await placements.findByRun(orgId, 'run-1');
    expect(afterUpdate?.lastReason).toBe('still waiting');
    expect(afterUpdate?.attempt).toBe(2);
    expect(afterUpdate?.configRevision).toBe(4);
    expect(await placements.claim(orgId, 'run-1', 'owner-2', NOW, LATER)).toBe(false);
    await placements.release(orgId, 'run-1', 'owner-1');
    expect(await placements.claim(orgId, 'run-1', 'owner-2', NOW, LATER)).toBe(true);
  });

  test('only one concurrent placement claim wins', async () => {
    const orgId = await org('placement-race');
    await placements.upsert(placementRow({ orgId, runId: 'run-race' }));
    const [first, second] = await Promise.all([
      placements.claim(orgId, 'run-race', 'owner-a', NOW, LATER),
      placements.claim(orgId, 'run-race', 'owner-b', NOW, LATER),
    ]);
    expect([first, second].filter((value) => value)).toHaveLength(1);
  });

  test('removeClaimed only removes the owning claim', async () => {
    const orgId = await org('placement-remove');
    await placements.upsert(placementRow({ orgId, runId: 'run-owned' }));
    expect(await placements.claim(orgId, 'run-owned', 'owner-1', NOW, LATER)).toBe(true);
    expect(await placements.removeClaimed(orgId, 'run-owned', 'owner-2')).toBe(false);
    expect(await placements.findByRun(orgId, 'run-owned')).not.toBeNull();
    expect(await placements.removeClaimed(orgId, 'run-owned', 'owner-1')).toBe(true);
    expect(await placements.findByRun(orgId, 'run-owned')).toBeNull();
  });

  test('the same run id stays isolated between orgs', async () => {
    const orgA = await org('placement-a');
    const orgB = await org('placement-b');
    await placements.upsert(placementRow({ orgId: orgA, runId: 'run-shared', profileId: 'p-a' }));
    await placements.upsert(placementRow({ orgId: orgB, runId: 'run-shared', profileId: 'p-b' }));

    expect((await placements.listByOrg(orgA))[0]?.profileId).toBe('p-a');
    expect((await placements.listByOrg(orgB))[0]?.profileId).toBe('p-b');
    expect(await placements.listByProfile(orgA, 'p-b')).toHaveLength(0);
    expect(await placements.listByProfile(orgB, 'p-b')).toHaveLength(1);
    await placements.remove(orgA, 'run-shared');
    expect(await placements.findByRun(orgA, 'run-shared')).toBeNull();
    expect(await placements.findByRun(orgB, 'run-shared')).not.toBeNull();
  });

  test('pending run events are inserted once and claimed by one delivery', async () => {
    const orgId = await org('events');
    for (const seq of [1, 2, 3]) {
      await events.insert(orgId, event({ orgId, runId: 'run-1', seq }));
      await events.insert(orgId, event({ orgId, runId: 'run-1', seq }));
    }
    expect(await events.listPending(orgId, 'run-1', 1)).toHaveLength(3);

    const [first, second] = await Promise.all([
      events.claimForDelivery(orgId, 'owner-a', NOW, LATER),
      events.claimForDelivery(orgId, 'owner-b', NOW, LATER),
    ]);
    const claimed = [...first, ...second];
    expect(claimed).toHaveLength(3);
    expect(new Set(claimed.map((row) => row.seq)).size).toBe(3);
    expect(await events.claimForDelivery(orgId, 'owner-c', NOW, LATER)).toHaveLength(0);
  });

  test('acking deletes each pending event once and ignores other epochs', async () => {
    const orgId = await org('events-ack');
    for (const seq of [1, 2, 3]) {
      await events.insert(orgId, event({ orgId, runId: 'run-ack', seq }));
    }
    await events.insert(orgId, event({ orgId, runId: 'run-ack', seq: 1, epoch: 2 }));

    const [first, second] = await Promise.all([
      events.ackThrough(orgId, 'run-ack', 1, 3),
      events.ackThrough(orgId, 'run-ack', 1, 3),
    ]);
    expect(first + second).toBe(3);
    expect(await events.listPending(orgId, 'run-ack', 1)).toEqual([]);
    expect(await events.listPending(orgId, 'run-ack', 2)).toHaveLength(1);
    expect(await events.ackThrough(orgId, 'run-ack', 1, 3)).toBe(0);
  });

  test('the same run, epoch and seq stay isolated between orgs', async () => {
    const orgA = await org('events-a');
    const orgB = await org('events-b');
    await events.insert(orgA, event({ orgId: orgA, runId: 'run-shared', seq: 1 }));
    await events.insert(orgB, event({ orgId: orgB, runId: 'run-shared', seq: 1 }));

    expect(await events.ackThrough(orgA, 'run-shared', 1, 1)).toBe(1);
    expect(await events.listAllPending(orgA)).toHaveLength(0);
    expect(await events.listAllPending(orgB)).toHaveLength(1);
    await events.deleteRun(orgB, 'run-shared', 1);
    expect(await events.listAllPending(orgB)).toHaveLength(0);
  });
}

describe('fleet placement and pending event stores on SQLite', () => {
  placementEventsSuite(() => fleetSqliteHarness(HOME));
});

const describePostgres = RUN_POSTGRES ? describe : describe.skip;
describePostgres('fleet placement and pending event stores on Postgres', () => {
  placementEventsSuite(fleetPostgresHarness);
});
