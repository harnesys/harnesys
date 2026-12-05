import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { TaskEnvelope } from '@harnesys/contracts';
import { NODE_COMMANDS_CLAIM_TTL_SEC } from '../../domain/fleet/work-claim.constants.ts';
import type { WorkerCommand } from '../../domain/fleet/worker-command.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import {
  type FleetHarness,
  fleetPostgresHarness,
  fleetSqliteHarness,
  RUN_POSTGRES,
  tempFleetHome,
} from './fleet-adapters.fixture.ts';
import { NodeCommandQueueAdapter } from './node-command-queue.adapter.ts';
import { NodeSnapshotAckAdapter } from './node-snapshot-ack.adapter.ts';
import { WorkerOrgOperationReceiptAdapter } from './worker-org-operation-receipt.adapter.ts';

const HOME = tempFleetHome('node-runtime');

const command: WorkerCommand = { type: 'WORK_CANCEL', runId: 'run-1' };

const RUN_PLACE_THREAD_ID = '11111111-1111-4111-8111-111111111111';
const RUN_PLACE_AGENT_ID = '22222222-2222-4222-8222-222222222222';

function runPlace(runId: string, leaseEpoch: number): WorkerCommand {
  const envelope: TaskEnvelope = {
    threadId: RUN_PLACE_THREAD_ID,
    runId,
    agentId: RUN_PLACE_AGENT_ID,
    secretNames: [],
    varNames: [],
    leaseEpoch,
    expiresAt: '2026-12-03T00:00:00.000Z',
    configRevision: 1,
    attachments: [],
  };
  return { type: 'RUN_PLACE', envelope };
}

function nodeRuntimeSuite(createHarness: () => FleetHarness): void {
  let harness: FleetHarness;
  let commands: NodeCommandQueueAdapter;
  let acks: NodeSnapshotAckAdapter;
  let receipts: WorkerOrgOperationReceiptAdapter;
  const orgIds: string[] = [];

  async function org(label: string): Promise<string> {
    const orgId = await harness.createOrg(label);
    orgIds.push(orgId);
    return orgId;
  }

  beforeAll(() => {
    harness = createHarness();
    bindOrgTransactions(new OrgTransactionStore(harness.provider, harness.logger));
    commands = new NodeCommandQueueAdapter(harness.provider, harness.logger);
    acks = new NodeSnapshotAckAdapter(harness.provider);
    receipts = new WorkerOrgOperationReceiptAdapter(harness.provider);
  });

  afterAll(async () => {
    unbindOrgTransactions();
    await harness.cleanup(orgIds);
  });

  test('node commands move pending to claimed to done exactly once', async () => {
    const orgId = await org('commands');
    await commands.enqueue(orgId, 'node-1', command);
    const pending = await commands.list(orgId, 'node-1');
    expect(pending).toHaveLength(1);

    const [first, second] = await Promise.all([
      commands.claim(orgId, 'node-1', pending[0]?.id ?? ''),
      commands.claim(orgId, 'node-1', pending[0]?.id ?? ''),
    ]);
    expect([first, second].filter((value) => value !== null)).toHaveLength(1);
    expect(await commands.list(orgId, 'node-1')).toHaveLength(0);

    await commands.complete(orgId, pending[0]?.id ?? '');
    expect(await commands.list(orgId, 'node-1')).toHaveLength(0);
    expect(await commands.claim(orgId, 'node-1', pending[0]?.id ?? '')).toBeNull();
  });

  test('a released command can be claimed again by the same node', async () => {
    const orgId = await org('release');
    await commands.enqueue(orgId, 'node-1', command);
    const pending = await commands.list(orgId, 'node-1');
    expect(await commands.claim(orgId, 'node-1', pending[0]?.id ?? '')).not.toBeNull();
    await commands.release(orgId, pending[0]?.id ?? '');
    expect(await commands.claim(orgId, 'node-1', pending[0]?.id ?? '')).not.toBeNull();
  });

  test('removeByRunPlace deletes claimed rows and keeps newer epochs', async () => {
    const orgId = await org('ack-claimed');
    await commands.enqueue(orgId, 'node-1', runPlace('run-1', 1));
    await commands.enqueue(orgId, 'node-1', runPlace('run-1', 3));
    const pending = await commands.list(orgId, 'node-1');
    const old = pending.find(
      (row) => row.command.type === 'RUN_PLACE' && row.command.envelope.leaseEpoch === 1,
    );
    if (!old) {
      throw new Error('missing epoch 1 placement');
    }
    await commands.claim(orgId, 'node-1', old.id);

    await commands.removeByRunPlace(orgId, 'node-1', 'run-1', 1);
    await commands.release(orgId, old.id);

    const left = await commands.list(orgId, 'node-1');
    expect(left).toHaveLength(1);
    expect(left[0]?.command).toMatchObject({
      type: 'RUN_PLACE',
      envelope: { runId: 'run-1', leaseEpoch: 3 },
    });
  });

  test('stale claimed rows are reclaimed after the claim ttl', async () => {
    const orgId = await org('claim-reclaim');
    await commands.enqueue(orgId, 'node-1', runPlace('run-2', 1));
    const pending = await commands.list(orgId, 'node-1');
    const row = pending[0];
    if (!row) {
      throw new Error('missing queued placement');
    }
    await commands.claim(orgId, 'node-1', row.id);

    const session = await harness.provider.openOrg(orgId);
    await session.kysely
      .updateTable('node_commands')
      .set({
        claimed_at: new Date(Date.now() - (NODE_COMMANDS_CLAIM_TTL_SEC + 10) * 1000).toISOString(),
      })
      .where('id', '=', row.id)
      .execute();

    const reclaimed = await commands.list(orgId, 'node-1');
    expect(reclaimed).toHaveLength(1);
    expect(await commands.claim(orgId, 'node-1', row.id)).not.toBeNull();
  });

  test('the same command id space stays isolated between orgs', async () => {
    const orgA = await org('commands-a');
    const orgB = await org('commands-b');
    await commands.enqueue(orgA, 'node-shared', command);
    await commands.enqueue(orgB, 'node-shared', { type: 'WORK_CANCEL', runId: 'run-b' });

    const a = await commands.list(orgA, 'node-shared');
    const b = await commands.list(orgB, 'node-shared');
    expect(a).toHaveLength(1);
    expect(b).toHaveLength(1);
    expect(await commands.claim(orgA, 'node-shared', b[0]?.id ?? '')).toBeNull();
    expect(await commands.claim(orgB, 'node-shared', b[0]?.id ?? '')).not.toBeNull();
    expect(await commands.list(orgA, 'node-shared')).toHaveLength(1);
  });

  test('snapshot acks are idempotent and org scoped', async () => {
    const orgA = await org('acks-a');
    const orgB = await org('acks-b');
    await Promise.all([
      acks.record(orgA, 'node-shared', 3, 'accepted'),
      acks.record(orgA, 'node-shared', 3, 'accepted'),
    ]);
    expect(await acks.find(orgA, 'node-shared')).toEqual({ revision: 3, status: 'accepted' });
    expect(await acks.isReadyForRevision(orgA, 'node-shared', 3)).toBe(true);
    expect(await acks.isReadyForRevision(orgA, 'node-shared', 2)).toBe(false);
    expect(await acks.find(orgB, 'node-shared')).toBeNull();

    await acks.record(orgB, 'node-shared', 9, 'incompatible');
    expect(await acks.find(orgA, 'node-shared')).toEqual({ revision: 3, status: 'accepted' });
    expect(await acks.find(orgB, 'node-shared')).toEqual({
      revision: 9,
      status: 'incompatible',
    });

    const session: OrgSession = await harness.provider.openOrg(orgA);
    const counted = await session.kysely
      .selectFrom('node_snapshot_acks')
      .select((eb) => eb.fn.countAll().as('count'))
      .where('org_id', '=', orgA)
      .executeTakeFirstOrThrow();
    expect(Number(counted.count)).toBe(1);
  });

  test('worker receipts store one result per operation under concurrency', async () => {
    const orgId = await org('receipts');
    const [first, second] = await Promise.all([
      receipts.save(orgId, 'run-1', 'operation-1', { ok: true, winner: 'a' }),
      receipts.save(orgId, 'run-1', 'operation-1', { ok: true, winner: 'b' }),
    ]);
    expect(first).toEqual(second);
    expect(await receipts.find(orgId, 'run-1', 'operation-1')).toEqual(first);

    const session = await harness.provider.openOrg(orgId);
    const counted = await session.kysely
      .selectFrom('worker_org_operation_receipts')
      .select((eb) => eb.fn.countAll().as('count'))
      .where('org_id', '=', orgId)
      .executeTakeFirstOrThrow();
    expect(Number(counted.count)).toBe(1);
  });

  test('worker receipts keep equal run and operation ids separate between orgs', async () => {
    const orgA = await org('receipts-a');
    const orgB = await org('receipts-b');
    await receipts.save(orgA, 'run-shared', 'operation-shared', 'a');
    await receipts.save(orgB, 'run-shared', 'operation-shared', 'b');
    expect(await receipts.find(orgA, 'run-shared', 'operation-shared')).toBe('a');
    expect(await receipts.find(orgB, 'run-shared', 'operation-shared')).toBe('b');
  });
}

describe('fleet node runtime stores on SQLite', () => {
  nodeRuntimeSuite(() => fleetSqliteHarness(HOME));
});

const describePostgres = RUN_POSTGRES ? describe : describe.skip;
describePostgres('fleet node runtime stores on Postgres', () => {
  nodeRuntimeSuite(fleetPostgresHarness);
});
