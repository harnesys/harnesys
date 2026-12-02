import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AppConfig } from '../../../config.schema.ts';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { PostgresPersistenceProvider } from '../persistence/postgres/postgres-persistence-provider.ts';
import {
  DATABASE_URL,
  postgresConfig,
  RUN_POSTGRES,
  uniqueId,
} from '../persistence/postgres/postgres-run-path.fixture.ts';
import { SecretStoreAdapter } from './secret-store.adapter.ts';

const describePostgres = RUN_POSTGRES ? describe : describe.skip;

function layoutAt(home: string): HostFsLayoutPort {
  return {
    home: () => home,
    ensureHome: () => undefined,
  } as HostFsLayoutPort;
}

describePostgres('SecretStoreAdapter on Postgres', () => {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-secret-pg-'));
  const config: AppConfig = postgresConfig(DATABASE_URL);
  const provider = new PostgresPersistenceProvider(config);
  const store = new SecretStoreAdapter(layoutAt(home), provider, config);
  const createdOrgIds: string[] = [];

  function orgId(label: string): string {
    const id = uniqueId(`p4-secret-${label}`);
    createdOrgIds.push(id);
    return id;
  }

  afterAll(async () => {
    const first = createdOrgIds[0];
    if (first !== undefined) {
      const session = await provider.openOrg(first);
      await session.kysely.deleteFrom('secrets').where('org_id', 'in', createdOrgIds).execute();
    }
    await provider.onModuleDestroy();
    rmSync(home, { recursive: true, force: true });
  });

  test('roundtrip set then get', async () => {
    const org = orgId('roundtrip');
    await store.set(org, 'cloud:google:tokens', '{"refresh":"abc"}');
    expect(await store.get(org, 'cloud:google:tokens')).toBe('{"refresh":"abc"}');
  });

  test('same key in two orgs stays isolated', async () => {
    const orgA = orgId('isolation-a');
    const orgB = orgId('isolation-b');
    await store.set(orgA, 'shared', 'first');
    await store.set(orgB, 'shared', 'second');
    expect(await store.get(orgA, 'shared')).toBe('first');
    expect(await store.get(orgB, 'shared')).toBe('second');
    expect(await store.listKeys(orgA)).toEqual(['shared']);
    expect(await store.listKeys(orgB)).toEqual(['shared']);
    await store.set(orgA, 'shared', 'updated');
    expect(await store.get(orgA, 'shared')).toBe('updated');
    expect(await store.get(orgB, 'shared')).toBe('second');
    await store.delete(orgB, 'shared');
    expect(await store.get(orgB, 'shared')).toBeNull();
    expect(await store.get(orgA, 'shared')).toBe('updated');
    expect(await store.listKeys(orgB)).toEqual([]);
    expect(await store.listKeys(orgA)).toEqual(['shared']);
  });
});
