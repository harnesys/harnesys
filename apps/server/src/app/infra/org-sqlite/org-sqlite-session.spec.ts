import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import {
  invalidateOrgSqliteCache,
  type OrgSqliteHandle,
  openOrgSqlite,
} from './org-sqlite-session.ts';

const ORG_ID = 'org-1';

function layoutAt(home: string): HostFsLayoutPort {
  return {
    orgDbPath: (orgId: string) => join(home, 'orgs', orgId, 'org.db'),
    ensureOrgDir: (orgId: string) => {
      mkdirSync(join(home, 'orgs', orgId), { recursive: true });
    },
  } as HostFsLayoutPort;
}

describe('org sqlite session', () => {
  let home: string;
  let layout: HostFsLayoutPort;
  let opened: OrgSqliteHandle[];

  function open(orgId: string): OrgSqliteHandle {
    const handle = openOrgSqlite(layout, orgId);
    opened.push(handle);
    return handle;
  }

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-org-sqlite-'));
    layout = layoutAt(home);
    opened = [];
  });

  afterEach(() => {
    invalidateOrgSqliteCache(layout, ORG_ID);
    for (const handle of opened.splice(0, opened.length)) {
      handle.sqlite.close();
    }
    rmSync(home, { recursive: true, force: true });
  });

  test('the same org id returns the identical handle twice', () => {
    const first = open(ORG_ID);
    const second = open(ORG_ID);

    expect(second).toBe(first);
    expect(second.sqlite).toBe(first.sqlite);
    expect(second.db).toBe(first.db);
  });

  test('invalidate drops the handle so the next call opens a new one', () => {
    const first = open(ORG_ID);

    invalidateOrgSqliteCache(layout, ORG_ID);
    const second = open(ORG_ID);

    expect(second).not.toBe(first);
    expect(second.sqlite).not.toBe(first.sqlite);
    expect(first.sqlite.query('SELECT 1 AS value').get()).toEqual({ value: 1 });
  });
});
