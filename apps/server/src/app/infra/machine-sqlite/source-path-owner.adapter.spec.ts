import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AppConfig } from '../../../config.schema.ts';
import { SourcePathOwnedByOtherOrgException } from '../../domain/source/source-path.error.ts';
import { HostFsLayoutAdapter } from '../fs-layout/host-fs-layout.adapter.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { SourcePathOwnerAdapter } from './source-path-owner.adapter.ts';

function configAt(home: string): AppConfig {
  return {
    environment: 'test',
    server: { host: '127.0.0.1', port: 47474, api: { prefix: 'api', version: undefined } },
    app: { name: 'test', version: '0.0.0' },
    harnesys: { home, masterKey: '', publicUrl: '', previewSubdomainPrefix: 'preview' },
    githubApp: {
      appId: '',
      privateKey: '',
      clientId: '',
      clientSecret: '',
      webhookSecret: '',
      appSlug: '',
    },
  };
}

describe('SourcePathOwnerAdapter', () => {
  let home = '';
  let provider: SqlitePersistenceProvider | undefined;

  afterEach(async () => {
    await provider?.onModuleDestroy();
    provider = undefined;
    if (home) {
      rmSync(home, { recursive: true, force: true });
      home = '';
    }
  });

  function makeAdapter(): SourcePathOwnerAdapter {
    home = mkdtempSync(join(tmpdir(), 'harnesys-path-owner-'));
    const layout = new HostFsLayoutAdapter(configAt(home));
    provider = new SqlitePersistenceProvider(layout);
    return new SourcePathOwnerAdapter(provider);
  }

  test('claim atomically updates same-org source_id and rejects other orgs without overwriting', async () => {
    const adapter = makeAdapter();

    await adapter.claim('/repo/a', 'org-a', 'src-1', 'host-1');
    expect(await adapter.findOwner('/repo/a', 'host-1')).toEqual({
      hostId: 'host-1',
      pathKey: '/repo/a',
      orgId: 'org-a',
      sourceId: 'src-1',
    });

    await adapter.claim('/repo/a', 'org-a', 'src-2', 'host-1');
    expect(await adapter.findOwner('/repo/a', 'host-1')).toMatchObject({
      orgId: 'org-a',
      sourceId: 'src-2',
    });

    await expect(adapter.claim('/repo/a', 'org-b', 'src-b', 'host-1')).rejects.toThrow(
      SourcePathOwnedByOtherOrgException,
    );
    expect(await adapter.findOwner('/repo/a', 'host-1')).toMatchObject({
      orgId: 'org-a',
      sourceId: 'src-2',
    });
  });

  test('concurrent claims across orgs allow strictly one winner', async () => {
    const adapter = makeAdapter();

    const results = await Promise.allSettled([
      adapter.claim('/repo/race', 'org-a', 'src-a', 'host-1'),
      adapter.claim('/repo/race', 'org-b', 'src-b', 'host-1'),
    ]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
    const winner = await adapter.findOwner('/repo/race', 'host-1');
    expect(winner).not.toBeNull();
    expect(['org-a', 'org-b']).toContain(winner?.orgId ?? '');
  });

  test('releaseByOrg deletes all rows for the target org while preserving other orgs', async () => {
    const adapter = makeAdapter();

    await adapter.claim('/repo/a1', 'org-a', 'src-1', 'host-1');
    await adapter.claim('/repo/a2', 'org-a', 'src-2', 'host-2');
    await adapter.claim('/repo/b1', 'org-b', 'src-3', 'host-1');

    await adapter.releaseByOrg('org-a');

    expect(await adapter.findOwner('/repo/a1', 'host-1')).toBeNull();
    expect(await adapter.findOwner('/repo/a2', 'host-2')).toBeNull();
    expect(await adapter.findOwner('/repo/b1', 'host-1')).toMatchObject({
      orgId: 'org-b',
      sourceId: 'src-3',
    });

    // Previously blocked path can now be claimed by another org.
    await adapter.claim('/repo/a1', 'org-b', 'src-4', 'host-1');
    expect(await adapter.findOwner('/repo/a1', 'host-1')).toMatchObject({
      orgId: 'org-b',
      sourceId: 'src-4',
    });
  });
});
