import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { invalidateMachineSqliteCache, withMachineSqlite } from './machine-sqlite-session.ts';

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

  afterEach(() => {
    invalidateMachineSqliteCache(layout);
    rmSync(home, { recursive: true, force: true });
  });

  test('the same machine path returns the identical db twice', () => {
    const first = withMachineSqlite(layout, (db) => db);
    const second = withMachineSqlite(layout, (db) => db);

    expect(second).toBe(first);
  });

  test('invalidate drops the handle so the next call opens a new db', () => {
    const first = withMachineSqlite(layout, (db) => db);

    invalidateMachineSqliteCache(layout);
    const second = withMachineSqlite(layout, (db) => db);

    expect(second).not.toBe(first);
  });
});
