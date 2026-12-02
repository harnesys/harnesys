import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import {
  invalidateOrgSqliteCache,
  type OrgSqliteHandle,
  openOrgSqlite,
  teardownOrgSqlite,
} from '../org-sqlite/org-sqlite-session.ts';
import { KnowledgeAdapter } from './knowledge.adapter.ts';

const ORG_ID = 'org-knowledge';

function layoutAt(home: string): HostFsLayoutPort {
  return {
    orgDbPath: (orgId: string) => join(home, 'orgs', orgId, 'org.db'),
    orgDir: (orgId: string) => join(home, 'orgs', orgId),
    threadDir: (orgId: string, threadId: string) => join(home, 'orgs', orgId, 'threads', threadId),
    ensureOrgDir: (orgId: string) => {
      mkdirSync(join(home, 'orgs', orgId), { recursive: true });
    },
  } as HostFsLayoutPort;
}

describe('KnowledgeAdapter teardown', () => {
  let home = '';
  let layout: HostFsLayoutPort;
  let handle: OrgSqliteHandle | undefined;

  afterEach(() => {
    if (home) {
      invalidateOrgSqliteCache(layout, ORG_ID);
    }
    handle = undefined;
    if (home) {
      rmSync(home, { recursive: true, force: true });
    }
  });

  test('evicts the per-org runtime so the next use reopens the new database', async () => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-knowledge-teardown-'));
    layout = layoutAt(home);
    const adapter = new KnowledgeAdapter(
      layout,
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
    );
    adapter.cancel(ORG_ID, 'source-1');
    handle = openOrgSqlite(layout, ORG_ID);

    await teardownOrgSqlite(layout, ORG_ID);

    expect(() => handle?.sqlite.query('SELECT 1 AS value').get()).toThrow();
    expect(adapter.getIndexState(ORG_ID, 'source-1')).toMatchObject({
      sourceId: 'source-1',
      status: 'idle',
    });
    expect(adapter.getSettings(ORG_ID, 'source-1').sourceId).toBe('source-1');
    expect(() => adapter.cancel(ORG_ID, 'source-1')).not.toThrow();
  });
});
