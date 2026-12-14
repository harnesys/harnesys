import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { OrgAuditAdapter } from '../../org-sqlite/org-audit.adapter.ts';
import { OrgConfigRevisionAdapter } from '../../org-sqlite/org-config-revision.adapter.ts';
import { SignalStoreAdapter } from '../../org-sqlite/signal-store.adapter.ts';
import { SourceOperationGrantAdapter } from '../../org-sqlite/source-operation-grant.adapter.ts';
import { SourceWriteLeaseAdapter } from '../../org-sqlite/source-write-lease.adapter.ts';
import { PostgresAuxHarness } from './postgres-runtime-aux.fixture.ts';

const DATABASE_URL = process.env.DATABASE_URL?.trim() ?? '';
const RUN_POSTGRES = /^postgres(ql)?:\/\//.test(DATABASE_URL);
const describePostgres = RUN_POSTGRES ? describe : describe.skip;

describePostgres('runtime governance stores on Postgres', () => {
  const harness = new PostgresAuxHarness(DATABASE_URL);

  beforeAll(() => harness.init());
  afterAll(() => harness.close());

  test('org audit appends durably and lists with org-scoped filters', async () => {
    const audit = new OrgAuditAdapter(harness.provider);
    const orgA = await harness.orgId('audit-a');
    const orgB = await harness.orgId('audit-b');
    await audit.append(orgA, {
      id: crypto.randomUUID(),
      at: '2026-01-01T00:00:00.000Z',
      actorKind: 'user',
      actorId: 'user-1',
      viaNodeId: null,
      action: 'run_requested',
      resource: 'run-a',
      result: 'accepted',
    });
    await audit.append(orgA, {
      id: crypto.randomUUID(),
      at: '2026-01-02T00:00:00.000Z',
      actorKind: 'system',
      actorId: 'system',
      viaNodeId: null,
      action: 'run_finished',
      resource: 'run-a',
      result: 'ok',
    });
    await audit.append(orgB, {
      id: crypto.randomUUID(),
      at: '2026-01-01T00:00:00.000Z',
      actorKind: 'user',
      actorId: 'user-1',
      viaNodeId: null,
      action: 'run_requested',
      resource: 'run-b',
      result: 'accepted',
    });
    const page = await audit.list(orgA, { limit: 10, offset: 0 });
    expect(page.total).toBe(2);
    expect(page.items.map((row) => row.resource)).toEqual(['run-a', 'run-a']);
    const filtered = await audit.list(orgA, {
      limit: 10,
      offset: 0,
      action: 'run_',
      q: 'RUN-A',
    });
    expect(filtered.total).toBe(2);
    const orgBPage = await audit.list(orgB, { limit: 10, offset: 0 });
    expect(orgBPage.total).toBe(1);
    expect(orgBPage.items[0]?.resource).toBe('run-b');
  });

  test('signals fire sticky and stay org-scoped', async () => {
    const signals = new SignalStoreAdapter(harness.provider);
    const orgA = await harness.orgId('signals-a');
    const orgB = await harness.orgId('signals-b');
    expect(await signals.isFired(orgA, 'deploy:done')).toBe(false);
    await signals.recordFire(orgA, 'deploy:done');
    await signals.recordFire(orgA, 'deploy:done');
    expect(await signals.isFired(orgA, 'deploy:done')).toBe(true);
    expect(await signals.isFired(orgB, 'deploy:done')).toBe(false);
  });

  test('config revisions bump once per content hash and are atomic under concurrency', async () => {
    const revisions = new OrgConfigRevisionAdapter(harness.provider, harness.transactions);
    const org = await harness.orgId('revision');
    expect(await revisions.get(org)).toEqual({ revision: 0, contentHash: '' });
    await Promise.all(Array.from({ length: 8 }, () => revisions.sync(org, 'hash-1')));
    expect(await revisions.get(org)).toEqual({ revision: 1, contentHash: 'hash-1' });
    expect(await revisions.sync(org, 'hash-2')).toEqual({ revision: 2, bumped: true });
    expect(await revisions.sync(org, 'hash-2')).toEqual({ revision: 2, bumped: false });
  });

  test('source operation grants are consumed once and only by the granted node', async () => {
    const grants = new SourceOperationGrantAdapter(harness.provider);
    const org = await harness.orgId('grant');
    const future = new Date(Date.now() + 60_000).toISOString();
    await grants.create({
      operationId: 'op-1',
      orgId: org,
      nodeId: 'node-1',
      sourceId: 'source-1',
      credRef: 'cred-1',
      expiresAt: future,
    });
    expect(await grants.consume(org, 'op-1', 'node-2')).toBeNull();
    const consumed = await grants.consume(org, 'op-1', 'node-1');
    expect(consumed?.credRef).toBe('cred-1');
    expect(consumed?.consumedAt).not.toBeNull();
    expect(await grants.consume(org, 'op-1', 'node-1')).toBeNull();
  });

  test('source write leases keep one holder, renew and release in org scope', async () => {
    const leases = new SourceWriteLeaseAdapter(harness.provider, harness.transactions);
    const orgA = await harness.orgId('lease-a');
    const orgB = await harness.orgId('lease-b');
    const expiresAt = new Date(Date.now() + 60_000).toISOString();
    const first = await leases.acquire({
      orgId: orgA,
      sourceId: 'source-1',
      runId: 'run-a',
      nodeId: 'node-1',
      expiresAt,
    });
    expect(first.ok).toBe(true);
    const second = await leases.acquire({
      orgId: orgA,
      sourceId: 'source-1',
      runId: 'run-b',
      nodeId: 'node-2',
      expiresAt,
    });
    expect(second.ok).toBe(false);
    if (!second.ok) {
      expect(second.holder.runId).toBe('run-a');
    }
    const otherOrg = await leases.acquire({
      orgId: orgB,
      sourceId: 'source-1',
      runId: 'run-a',
      nodeId: 'node-1',
      expiresAt,
    });
    expect(otherOrg.ok).toBe(true);
    expect(
      await leases.renew({ orgId: orgA, sourceId: 'source-1', runId: 'run-a', expiresAt }),
    ).toBe(true);
    const reacquire = await leases.acquire({
      orgId: orgA,
      sourceId: 'source-1',
      runId: 'run-a',
      nodeId: 'node-1',
      expiresAt,
    });
    expect(reacquire.ok).toBe(true);
    if (reacquire.ok) {
      expect(reacquire.lease.leaseEpoch).toBe(2);
    }
    expect(await leases.release(orgA, 'source-1', 'run-b')).toBe(false);
    expect(await leases.release(orgA, 'source-1', 'run-a')).toBe(true);
    expect(await leases.find(orgA, 'source-1')).toBeNull();
  });
});
