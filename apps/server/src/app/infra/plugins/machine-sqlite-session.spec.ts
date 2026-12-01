import type { Database } from 'bun:sqlite';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { type MachineSqliteDb, withMachineSqlite } from './machine-sqlite-session.ts';

function layoutAt(home: string): HostFsLayoutPort {
  return {
    machineDbPath: () => join(home, 'machine.db'),
    ensureHome: () => {
      mkdirSync(home, { recursive: true });
    },
  } as HostFsLayoutPort;
}

function clientOf(db: MachineSqliteDb): Database {
  return (db as MachineSqliteDb & { $client: Database }).$client;
}

describe('machine sqlite session', () => {
  let home: string;
  let layout: HostFsLayoutPort;
  const opened: Database[] = [];

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-machine-sqlite-'));
    layout = layoutAt(home);
  });

  afterEach(() => {
    for (const sqlite of opened.splice(0, opened.length)) {
      sqlite.close();
    }
    rmSync(home, { recursive: true, force: true });
  });

  test('the same machine path returns the identical db twice', () => {
    const first = withMachineSqlite(layout, (db) => {
      opened.push(clientOf(db));
      return db;
    });
    const second = withMachineSqlite(layout, (db) => db);

    expect(second).toBe(first);
  });
});
