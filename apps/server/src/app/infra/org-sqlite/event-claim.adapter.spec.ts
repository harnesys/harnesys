import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { EventClaimAdapter } from './event-claim.adapter.ts';
import { openOrgSqlite, teardownOrgSqlite } from './org-sqlite-session.ts';

const ORG_A = 'org-a';
const ORG_B = 'org-b';
const FUTURE = '2030-01-01T00:00:00.000Z';
const PAST = '2026-01-01T00:00:00.000Z';
const NOW = '2026-03-01T00:00:00.000Z';

function createLayout(home: string): HostFsLayoutPort {
  return {
    orgDbPath: (orgId: string) => join(home, 'orgs', orgId, 'org.db'),
    orgDir: (orgId: string) => join(home, 'orgs', orgId),
    ensureOrgDir: (orgId: string) => {
      mkdirSync(join(home, 'orgs', orgId), { recursive: true });
    },
  } as HostFsLayoutPort;
}

function grantInput(orgId: string, runId: string, nodeId: string, leaseUntil: string, epoch = 1) {
  return { orgId, runId, nodeId, leaseEpoch: epoch, leaseUntil, token: `token-${nodeId}` };
}

describe('EventClaimAdapter', () => {
  let home = '';
  let layout: HostFsLayoutPort;
  let adapter: EventClaimAdapter;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-event-claim-'));
    layout = createLayout(home);
    const provider = new SqlitePersistenceProvider(layout);
    bindOrgTransactions(new OrgTransactionStore(provider, new RecordingLogger()));
    adapter = new EventClaimAdapter(provider);
  });

  afterEach(async () => {
    unbindOrgTransactions();
    await teardownOrgSqlite(layout, ORG_A);
    await teardownOrgSqlite(layout, ORG_B);
    rmSync(home, { recursive: true, force: true });
  });

  test('grant allows only one of two concurrent workers to own a fresh run', async () => {
    const [first, second] = await Promise.all([
      adapter.grant(grantInput(ORG_A, 'run-race', 'node-a', FUTURE)),
      adapter.grant(grantInput(ORG_A, 'run-race', 'node-b', FUTURE)),
    ]);

    const winner = [first, second].find((claim) => claim !== null);
    expect(winner).toBeDefined();
    if (winner === undefined) {
      throw new Error('no grant winner');
    }
    const loser = winner === first ? second : first;
    expect(loser).toBeNull();
    const stored = await adapter.findByRun(ORG_A, 'run-race');
    expect(stored?.nodeId).toBe(winner.nodeId);
    expect(stored?.token).toBe(winner.token);
    expect(stored?.leaseUntil).toBe(FUTURE);
  });

  test('grant stays blocked while the lease is active and takes over after expiry or done', async () => {
    const granted = await adapter.grant(grantInput(ORG_A, 'run-claim', 'node-a', FUTURE));
    expect(granted?.leaseEpoch).toBe(1);

    const blocked = await adapter.grant(grantInput(ORG_A, 'run-claim', 'node-b', FUTURE, 2));
    expect(blocked).toBeNull();
    expect((await adapter.findByRun(ORG_A, 'run-claim'))?.nodeId).toBe('node-a');

    const renewed = await adapter.grant(grantInput(ORG_A, 'run-claim', 'node-a', FUTURE, 2));
    expect(renewed?.leaseEpoch).toBe(2);
    expect(renewed?.token).toBe('token-node-a');

    await adapter.grant(grantInput(ORG_A, 'run-expired', 'node-b', PAST, 2));
    const afterExpiry = await adapter.grant(grantInput(ORG_A, 'run-expired', 'node-c', FUTURE, 3));
    expect(afterExpiry?.nodeId).toBe('node-c');
    expect(afterExpiry?.leaseEpoch).toBe(3);

    await adapter.grant(grantInput(ORG_A, 'run-done', 'node-a', PAST));
    expect(await adapter.markDone(ORG_A, 'run-done', 'node-a', NOW)).toBe(true);
    const afterDone = await adapter.grant(grantInput(ORG_A, 'run-done', 'node-b', FUTURE, 2));
    expect(afterDone?.nodeId).toBe('node-b');
    expect(afterDone?.doneAt).toBeNull();
  });

  test('renew and releaseExpired race leaves either a renewed live claim or no claim', async () => {
    await adapter.grant(grantInput(ORG_A, 'run-lease', 'node-a', PAST));
    const [renewed, released] = await Promise.all([
      adapter.renew({
        orgId: ORG_A,
        runId: 'run-lease',
        nodeId: 'node-a',
        leaseEpoch: 3,
        leaseUntil: FUTURE,
      }),
      adapter.releaseExpired(ORG_A, NOW),
    ]);

    const stored = await adapter.findByRun(ORG_A, 'run-lease');
    if (renewed) {
      expect(released).toBe(0);
      expect(stored?.leaseUntil).toBe(FUTURE);
      expect(stored?.leaseEpoch).toBe(3);
      return;
    }
    expect(released).toBe(1);
    expect(stored).toBeNull();
  });

  test('find, count, renew, markDone, and releaseExpired keep lease and timestamp rules', async () => {
    await adapter.grant(grantInput(ORG_A, 'run-a', 'node-a', FUTURE));
    await adapter.grant(grantInput(ORG_A, 'run-b', 'node-a', PAST));
    await adapter.grant(grantInput(ORG_A, 'run-c', 'node-b', PAST));

    expect(await adapter.countActiveByNode(ORG_A, 'node-a', NOW)).toBe(1);
    expect(await adapter.countActiveByNode(ORG_A, 'node-a', FUTURE)).toBe(0);
    expect((await adapter.findActiveByNode(ORG_A, 'node-a', NOW)).map((row) => row.runId)).toEqual([
      'run-a',
    ]);
    expect((await adapter.findExpired(ORG_A, NOW)).map((row) => row.runId).sort()).toEqual([
      'run-b',
      'run-c',
    ]);
    expect(await adapter.findExpired(ORG_A, PAST)).toHaveLength(2);

    expect(
      await adapter.renew({
        orgId: ORG_A,
        runId: 'run-a',
        nodeId: 'node-b',
        leaseEpoch: 9,
        leaseUntil: '2030-07-01T00:00:00.000Z',
      }),
    ).toBe(false);
    expect(
      await adapter.renew({
        orgId: ORG_A,
        runId: 'run-a',
        nodeId: 'node-a',
        leaseEpoch: 9,
        leaseUntil: '2030-07-01T00:00:00.000Z',
      }),
    ).toBe(true);
    expect((await adapter.findByRun(ORG_A, 'run-a'))?.leaseEpoch).toBe(9);

    expect(await adapter.markDone(ORG_A, 'run-b', 'node-b', NOW)).toBe(false);
    expect(await adapter.markDone(ORG_A, 'run-b', 'node-a', NOW)).toBe(true);
    expect(await adapter.markDone(ORG_A, 'run-b', 'node-a', NOW)).toBe(false);
    expect((await adapter.findByRun(ORG_A, 'run-b'))?.doneAt).toBe(NOW);

    expect(await adapter.releaseExpired(ORG_A, NOW)).toBe(1);
    expect(await adapter.findByRun(ORG_A, 'run-c')).toBeNull();
    expect(await adapter.findByRun(ORG_A, 'run-b')).not.toBeNull();
    expect(await adapter.findByRun(ORG_A, 'run-a')).not.toBeNull();
  });

  test('same run id in two orgs stays isolated, including rows with a mismatched org_id', async () => {
    const inA = await adapter.grant(grantInput(ORG_A, 'shared-run', 'node-a', FUTURE));
    const inB = await adapter.grant(grantInput(ORG_B, 'shared-run', 'node-b', FUTURE));
    expect(inA?.nodeId).toBe('node-a');
    expect(inB?.nodeId).toBe('node-b');
    expect((await adapter.findByRun(ORG_A, 'shared-run'))?.nodeId).toBe('node-a');
    expect((await adapter.findByRun(ORG_B, 'shared-run'))?.nodeId).toBe('node-b');

    const orgA = openOrgSqlite(layout, ORG_A);
    orgA.sqlite
      .query(
        `INSERT INTO event_claims (run_id, org_id, node_id, lease_epoch, lease_until, token, done_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run('foreign-run', ORG_B, 'node-x', 1, PAST, 'token-x', null);

    expect(await adapter.findByRun(ORG_A, 'foreign-run')).toBeNull();
    expect((await adapter.findExpired(ORG_A, NOW)).map((row) => row.runId)).toEqual([]);
    expect(await adapter.releaseExpired(ORG_A, NOW)).toBe(0);
    const rows = orgA.sqlite
      .query('SELECT COUNT(*) AS count FROM event_claims WHERE run_id = ?')
      .get('foreign-run') as { count: number };
    expect(rows.count).toBe(1);
  });
});
