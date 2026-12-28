import { afterAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AppConfig } from '../../../../config.schema.ts';
import { HostFsLayoutAdapter } from '../../fs-layout/host-fs-layout.adapter.ts';
import { AddonDbAccessAdapter, addonDataDirOf } from './addon-db-access.adapter.ts';

const ORG = 'org-volume';
const ADDON = 'acme.tools';

describe('AddonDbAccessAdapter volume', () => {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-addon-db-'));
  const layout = new HostFsLayoutAdapter({ harnesys: { home } } as AppConfig);
  const adapter = new AddonDbAccessAdapter(layout);

  afterAll(() => {
    adapter.closeAll();
    rmSync(home, { recursive: true, force: true });
  });

  test('writes and reads add-on data on the per-org volume', async () => {
    await adapter.exec(ORG, ADDON, 'CREATE TABLE notes (id TEXT PRIMARY KEY, body TEXT NOT NULL)');
    const inserted = await adapter.run(ORG, ADDON, 'INSERT INTO notes (id, body) VALUES (?, ?)', [
      'n1',
      'stored on the volume',
    ]);
    expect(inserted.changes).toBe(1);

    const row = await adapter.get(ORG, ADDON, 'SELECT body FROM notes WHERE id = ?', ['n1']);
    expect(row).toEqual({ body: 'stored on the volume' });

    const rows = await adapter.all(ORG, ADDON, 'SELECT id FROM notes');
    expect(rows).toEqual([{ id: 'n1' }]);

    expect(existsSync(join(addonDataDirOf(layout, ORG, ADDON), 'data.db'))).toBe(true);
    expect(existsSync(layout.orgDbPath(ORG))).toBe(false);
  });

  test('keeps add-on databases isolated per add-on', async () => {
    await adapter.exec(ORG, 'acme.other', 'CREATE TABLE notes (id TEXT PRIMARY KEY)');
    const rows = await adapter.all(ORG, 'acme.other', 'SELECT id FROM notes');
    expect(rows).toEqual([]);
  });

  test('closeOrg closes only the target org databases and leaves other orgs open', async () => {
    const otherOrg = 'org-other';
    await adapter.exec(otherOrg, ADDON, 'CREATE TABLE items (id TEXT PRIMARY KEY)');
    await adapter.run(otherOrg, ADDON, 'INSERT INTO items (id) VALUES (?)', ['i1']);

    adapter.closeOrg(ORG);

    const otherRows = await adapter.all(otherOrg, ADDON, 'SELECT id FROM items');
    expect(otherRows).toEqual([{ id: 'i1' }]);
  });
});
