import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { WorkerCommand } from '../../domain/fleet/worker-command.ts';
import type { OrgSession } from '../persistence/persistence-provider.ts';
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
    commands = new NodeCommandQueueAdapter(harness.provider, harness.logger);
    acks = new NodeSnapshotAckAdapter(harness.provider);
    receipts = new WorkerOrgOperationReceiptAdapter(harness.provider);
  });

  afterAll(async () => {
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
