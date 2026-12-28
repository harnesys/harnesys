import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'kysely';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { closeMachineSqlite, machineSqliteHandle } from './machine-sqlite-session.ts';

function layoutAt(home: string): HostFsLayoutPort {
  return {
    machineDbPath: () => join(home, 'machine.db'),
    ensureHome: () => {
      mkdirSync(home, { recursive: true });
    },
  } as HostFsLayoutPort;
}

describe('machine sqlite session', () => {
  let home: string;
  let layout: HostFsLayoutPort;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-machine-sqlite-'));
    layout = layoutAt(home);
  });

  afterEach(async () => {
    await closeMachineSqlite(layout);
    rmSync(home, { recursive: true, force: true });
  });

  test('the same machine path returns the identical session twice without repeating ensureHome', () => {
    let ensureHomeCalls = 0;
    const countedLayout = {
      machineDbPath: () => join(home, 'machine.db'),
      ensureHome: () => {
        ensureHomeCalls += 1;
        mkdirSync(home, { recursive: true });
      },
    } as HostFsLayoutPort;
    const first = machineSqliteHandle(countedLayout).session;
    const second = machineSqliteHandle(countedLayout).session;

    expect(second).toBe(first);
    expect(first.dialect).toBe('sqlite');
    expect(ensureHomeCalls).toBe(1);
  });

  test('opens the five global machine tables without org scope', async () => {
    const { kysely } = machineSqliteHandle(layout).session;
    const tables = await sql<{ name: string }>`
      SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name
    `.execute(kysely);
    expect(tables.rows.map((row) => row.name)).toEqual([
      'eula_consents',
      'plugin_catalog_entries',
      'plugin_registries',
      'presets',
      'source_path_owners',
    ]);
    const presetColumns = await sql<{ name: string }>`
      PRAGMA table_info(presets)
    `.execute(kysely);
    expect(presetColumns.rows.map((row) => row.name)).not.toContain('org_id');
  });
});
