import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MachineOrgEntry } from '@harnesys/contracts';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { OrgMachineStoreAdapter } from './org-machine-store.adapter.ts';

function orgUuid(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

function entry(orgId: string, name = orgId): MachineOrgEntry {
  return {
    orgId,
    name,
    description: '',
    role: 'relay',
  };
}

describe('OrgMachineStoreAdapter', () => {
  const dirs: string[] = [];

  function createStore(): { dir: string; path: string; store: OrgMachineStoreAdapter } {
    const dir = mkdtempSync(join(tmpdir(), 'org-machine-store-'));
    dirs.push(dir);
    const machinePath = join(dir, 'orgs.json');
    const layout: HostFsLayoutPort = {
      machinePath: () => machinePath,
      ensureHome: () => {},
    } as never;
    return { dir, path: machinePath, store: new OrgMachineStoreAdapter(layout) };
  }

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('serializes concurrent/rapid writes with unique temp files and leaves no .tmp artifacts', async () => {
    const { dir, store } = createStore();
    await Promise.all(
      Array.from({ length: 25 }, (_, i) =>
        Promise.resolve().then(() => {
          store.upsert(entry(orgUuid(i + 1), `Org ${i + 1}`));
        }),
      ),
    );
    const listed = store.list();
    expect(listed).toHaveLength(25);
    const leftoverTmp = readdirSync(dir).filter((name) => name.endsWith('.tmp'));
    expect(leftoverTmp).toEqual([]);
  });

  test('invalidates in-memory mtime/size cache when orgs.json changes externally', () => {
    const { path, store } = createStore();
    const orgA = orgUuid(1);
    const orgExternal = orgUuid(2);
    const orgMutated = orgUuid(3);
    store.upsert(entry(orgA, 'Alpha'));
    expect(store.list().map((o) => o.orgId)).toEqual([orgA]);

    // Mutating returned list does not corrupt cached entries.
    const listCopy = store.list();
    listCopy.push(entry(orgMutated, 'Mutated'));
    expect(store.list().map((o) => o.orgId)).toEqual([orgA]);

    // External modification changes size and/or mtime -> cache invalidates and reloads.
    const raw = JSON.parse(readFileSync(path, 'utf8')) as {
      version: 1;
      orgs: MachineOrgEntry[];
      activeOrgId: string | null;
    };
    raw.orgs.push(entry(orgExternal, 'External'));
    writeFileSync(path, `${JSON.stringify(raw, null, 2)}\n`);
    const future = new Date(Date.now() + 5_000);
    utimesSync(path, future, future);

    expect(store.list().map((o) => o.orgId)).toEqual([orgA, orgExternal]);
  });

  test('two store instances sharing orgs.json observe each other atomic rename writes', () => {
    const { dir, path, store: storeA } = createStore();
    const layoutB: HostFsLayoutPort = {
      machinePath: () => path,
      ensureHome: () => {},
    } as never;
    const storeB = new OrgMachineStoreAdapter(layoutB);

    const org1 = orgUuid(10);
    const org2 = orgUuid(20);
    storeA.upsert(entry(org1, 'One'));
    expect(storeB.list().map((o) => o.orgId)).toEqual([org1]);

    storeB.upsert(entry(org2, 'Two'));
    expect(storeA.list().map((o) => o.orgId)).toEqual([org1, org2]);

    const leftoverTmp = readdirSync(dir).filter((name) => name.endsWith('.tmp'));
    expect(leftoverTmp).toEqual([]);
  });
});
