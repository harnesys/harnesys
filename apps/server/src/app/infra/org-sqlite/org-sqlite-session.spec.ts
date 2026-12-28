import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { orgs } from './org.schema.ts';
import {
  invalidateOrgSqliteCache,
  type OrgSqliteHandle,
  OrgTeardownInProgressError,
  openOrgSqlite,
  registerOrgTeardownHook,
  teardownOrgSqlite,
} from './org-sqlite-session.ts';

const ORG_ID = 'org-1';

function layoutAt(home: string): HostFsLayoutPort {
  return {
    orgDbPath: (orgId: string) => join(home, 'orgs', orgId, 'org.db'),
    orgDir: (orgId: string) => join(home, 'orgs', orgId),
    ensureOrgDir: (orgId: string) => {
      mkdirSync(join(home, 'orgs', orgId), { recursive: true });
    },
  } as HostFsLayoutPort;
}

describe('org sqlite session', () => {
  let home: string;
  let layout: HostFsLayoutPort;

  function open(orgId: string): OrgSqliteHandle {
    return openOrgSqlite(layout, orgId);
  }

  function writeOrgName(handle: OrgSqliteHandle, name: string): void {
    handle.sqlite
      .query(
        'INSERT INTO orgs (id, name, created_at, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name',
      )
      .run(ORG_ID, name, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
  }

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-org-sqlite-'));
    layout = layoutAt(home);
  });

  afterEach(() => {
    invalidateOrgSqliteCache(layout, ORG_ID);
    rmSync(home, { recursive: true, force: true });
  });

  test('the same org id returns the identical handle twice', () => {
    const first = open(ORG_ID);
    const second = open(ORG_ID);

    expect(second).toBe(first);
    expect(second.sqlite).toBe(first.sqlite);
    expect(second.db).toBe(first.db);
  });

  test('invalidate drops the cached handle and marks it closed', () => {
    const first = open(ORG_ID);

    invalidateOrgSqliteCache(layout, ORG_ID);

    expect(() => first.sqlite.query('SELECT 1 AS value').get()).toThrow();
  });

  test('teardown closes the writer, the lazy reader, and both Kysely instances', async () => {
    const handle = open(ORG_ID);
    writeOrgName(handle, 'Before');
    const reader = handle.reader;
    const kyselyReader = handle.kyselyReader;
    const dbPath = layout.orgDbPath(ORG_ID);

    await teardownOrgSqlite(layout, ORG_ID);

    expect(() => handle.sqlite.query('SELECT 1 AS value').get()).toThrow();
    expect(() => reader.query('SELECT 1 AS value').get()).toThrow();
    await expect(kyselyReader.selectFrom('runs').selectAll().execute()).rejects.toThrow();
    await expect(handle.kysely.selectFrom('runs').selectAll().execute()).rejects.toThrow();
    expect(existsSync(`${dbPath}-wal`)).toBe(false);
    expect(existsSync(`${dbPath}-shm`)).toBe(false);
  });

  test('double teardown is a no-op and never opened orgs teardown safely', async () => {
    const handle = open(ORG_ID);
    writeOrgName(handle, 'Before');

    await teardownOrgSqlite(layout, ORG_ID);
    await teardownOrgSqlite(layout, ORG_ID);

    await expect(teardownOrgSqlite(layout, 'org-never-opened', () => 'done')).resolves.toBe('done');
  });

  test('reopening after a replace creates a working schema', async () => {
    const first = open(ORG_ID);
    writeOrgName(first, 'Before');
    await teardownOrgSqlite(layout, ORG_ID, () => {
      rmSync(layout.orgDir(ORG_ID), { recursive: true, force: true });
    });

    const second = open(ORG_ID);

    expect(second).not.toBe(first);
    expect(second.sqlite.query('SELECT name FROM orgs').get()).toBeNull();
    writeOrgName(second, 'After');
    expect(second.sqlite.query('SELECT name FROM orgs').get()).toEqual({ name: 'After' });
  });

  test('drain hooks settle before the handle closes and eviction runs after close', async () => {
    const handle = open(ORG_ID);
    let releaseDrain = (): void => {};
    const drainGate = new Promise<void>((resolve) => {
      releaseDrain = resolve;
    });
    const order: string[] = [];
    registerOrgTeardownHook(layout, {
      drain: async () => {
        await drainGate;
        order.push('drain');
        expect(handle.sqlite.query('SELECT 1 AS value').get()).toEqual({ value: 1 });
      },
      evict: () => {
        order.push('evict');
        expect(() => handle.sqlite.query('SELECT 1 AS value').get()).toThrow();
      },
    });

    const teardown = teardownOrgSqlite(layout, ORG_ID);
    expect(order).toEqual([]);
    releaseDrain();
    await teardown;

    expect(order).toEqual(['drain', 'evict']);
  });

  test('teardown closes a writer used through Drizzle and reopens cleanly', async () => {
    const first = open(ORG_ID);
    first.db
      .insert(orgs)
      .values({
        id: ORG_ID,
        name: 'Before',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      })
      .run();

    await teardownOrgSqlite(layout, ORG_ID);

    const second = open(ORG_ID);
    expect(second.sqlite.query('SELECT name FROM orgs').get()).toEqual({ name: 'Before' });
  });

  test('work runs while reopening is blocked and sees a fresh database afterwards', async () => {
    const handle = open(ORG_ID);
    writeOrgName(handle, 'Before');

    const result = await teardownOrgSqlite(layout, ORG_ID, () => {
      expect(() => openOrgSqlite(layout, ORG_ID)).toThrow(OrgTeardownInProgressError);
      rmSync(layout.orgDir(ORG_ID), { recursive: true, force: true });
      return 42;
    });

    expect(result).toBe(42);
    const reopened = open(ORG_ID);
    expect(reopened.sqlite.query('SELECT name FROM orgs').get()).toBeNull();
  });

  test('concurrent teardownOrgSqlite calls with work serialize without dropping workB', async () => {
    const handle = open(ORG_ID);
    writeOrgName(handle, 'Before');
    const order: string[] = [];
    let releaseWorkA = (): void => {};
    const gateA = new Promise<void>((resolve) => {
      releaseWorkA = resolve;
    });

    const first = teardownOrgSqlite(layout, ORG_ID, async () => {
      order.push('workA:start');
      await gateA;
      order.push('workA:end');
      return 'result-A';
    });
    const second = teardownOrgSqlite(layout, ORG_ID, async () => {
      order.push('workB:run');
      expect(() => openOrgSqlite(layout, ORG_ID)).toThrow(OrgTeardownInProgressError);
      return 'result-B';
    });

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(order).toEqual(['workA:start']);
    releaseWorkA();

    const [resA, resB] = await Promise.all([first, second]);
    expect(resA).toBe('result-A');
    expect(resB).toBe('result-B');
    expect(order).toEqual(['workA:start', 'workA:end', 'workB:run']);
  });

  test('closeOrgSqlite does not unlink WAL/SHM when no cached handle exists', () => {
    layout.ensureOrgDir(ORG_ID);
    const dbPath = layout.orgDbPath(ORG_ID);
    writeFileSync(`${dbPath}-wal`, 'uncheckpointed-wal-bytes');
    writeFileSync(`${dbPath}-shm`, 'shm-bytes');

    invalidateOrgSqliteCache(layout, ORG_ID);

    expect(existsSync(`${dbPath}-wal`)).toBe(true);
    expect(existsSync(`${dbPath}-shm`)).toBe(true);
  });
});
