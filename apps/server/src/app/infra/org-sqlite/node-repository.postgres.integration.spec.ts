import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bindStorageMode, unbindStorageMode } from '../../domain/persistence/storage-mode.ts';
import { FleetHubAdapter } from '../fleet-hub/fleet-hub.adapter.ts';
import { createTestLayout } from '../issues/board-repository.test-layout.ts';
import { PostgresPersistenceProvider } from '../persistence/postgres/postgres-persistence-provider.ts';
import {
  DATABASE_URL,
  postgresConfig,
  RUN_POSTGRES,
  uniqueId,
} from '../persistence/postgres/postgres-run-path.fixture.ts';
import { NodeRepositoryAdapter } from './node-repository.adapter.ts';

const describePostgres = RUN_POSTGRES ? describe : describe.skip;
const NOW = '2026-12-02T00:00:00.000Z';

describePostgres('NodeRepository and fleet presence on Postgres', () => {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-node-pg-'));
  const provider = new PostgresPersistenceProvider(postgresConfig(DATABASE_URL));
  const nodes = new NodeRepositoryAdapter(createTestLayout(home), provider);
  const hub = new FleetHubAdapter(nodes, null as never, null as never, null as never);
  const orgIds: string[] = [];

  async function org(): Promise<string> {
    const orgId = uniqueId('p42c-node');
    orgIds.push(orgId);
    const session = await provider.openOrg(orgId);
    await session.kysely
      .insertInto('orgs')
      .values({ id: orgId, name: `Org ${orgId}`, created_at: NOW, updated_at: NOW })
      .execute();
    return orgId;
  }

  beforeAll(() => {
    bindStorageMode('postgres');
  });

  afterAll(async () => {
    const session = await provider.openOrg(orgIds[0] ?? 'cleanup');
    await session.kysely.deleteFrom('orgs').where('id', 'in', orgIds).execute();
    await provider.onModuleDestroy();
    unbindStorageMode();
    rmSync(home, { recursive: true, force: true });
  });

  test('CRUD, presence and readOrgName', async () => {
    const orgId = await org();
    await nodes.insert(orgId, {
      id: 'worker-1',
      name: 'Worker One',
      role: 'worker',
      tokenHash: 'hash-1',
      enrolledAt: NOW,
      status: 'offline',
      lastSeenAt: null,
    });
    expect(await nodes.findById(orgId, 'worker-1')).toMatchObject({
      id: 'worker-1',
      tokenHash: 'hash-1',
      dockerAvailable: null,
      osSandboxAvailable: null,
    });
    expect((await nodes.findByTokenHash(orgId, 'hash-1'))?.id).toBe('worker-1');
    expect(await nodes.readOrgName(orgId)).toBe(`Org ${orgId}`);

    await nodes.updatePresence(orgId, 'worker-1', {
      lastSeenAt: new Date().toISOString(),
      status: 'online',
      diskFreeBytes: 1024,
      diskTotalBytes: 2048,
      dockerAvailable: true,
      osSandboxAvailable: true,
    });
    expect(await nodes.findById(orgId, 'worker-1')).toMatchObject({
      status: 'online',
      diskFreeBytes: 1024,
      dockerAvailable: true,
      osSandboxAvailable: true,
    });
    const presence = await hub.listPresence(orgId);
    expect(presence).toHaveLength(1);
    expect(presence[0]).toMatchObject({ id: 'worker-1', status: 'online', role: 'worker' });

    await nodes.setStatus(orgId, 'worker-1', 'draining');
    expect((await nodes.findById(orgId, 'worker-1'))?.status).toBe('draining');
    await nodes.updateRoleAndToken(orgId, 'worker-1', { role: 'worker', tokenHash: 'hash-2' });
    expect((await nodes.findByTokenHash(orgId, 'hash-2'))?.id).toBe('worker-1');
    await nodes.remove(orgId, 'worker-1');
    expect(await nodes.findById(orgId, 'worker-1')).toBeNull();
  });

  test('the same node id and name stay isolated between orgs', async () => {
    const orgA = await org();
    const orgB = await org();
    await nodes.insert(orgA, {
      id: 'node-shared',
      name: 'Shared',
      role: 'worker',
      tokenHash: 'hash-a',
      enrolledAt: NOW,
    });
    await nodes.insert(orgB, {
      id: 'node-shared',
      name: 'Shared',
      role: 'relay',
      tokenHash: 'hash-b',
      enrolledAt: NOW,
    });

    expect((await nodes.findById(orgA, 'node-shared'))?.role).toBe('worker');
    expect((await nodes.findById(orgB, 'node-shared'))?.role).toBe('relay');
    await nodes.setStatus(orgB, 'node-shared', 'online');
    expect((await nodes.findById(orgA, 'node-shared'))?.status).toBe('offline');
    expect((await hub.listPresence(orgA)).map((row) => row.id)).toEqual(['node-shared']);
    await nodes.remove(orgB, 'node-shared');
    expect(await nodes.findById(orgA, 'node-shared')).not.toBeNull();
  });

  test('node byte export is gated off Postgres', async () => {
    const orgId = await org();
    await expect(nodes.exportDbBytes(orgId)).rejects.toMatchObject({
      errorCode: 'UNSUPPORTED_ON_THIS_DEPLOYMENT',
    });
  });
});
