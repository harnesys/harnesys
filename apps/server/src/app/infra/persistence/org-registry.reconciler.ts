import type { Logger } from '@harnesys/brix';
import type { MachineOrgEntry } from '@harnesys/contracts';
import { sql } from 'kysely';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { MachinePersistenceProvider } from './persistence-provider.ts';

export interface OrgRegistryReconcileDeps {
  machine: MachinePersistenceProvider;
  machineConfig: MachineConfigPort;
  store: OrgMachineStore;
  logger: Logger;
}

interface RegistryRow {
  org_id: string;
  name: string;
  role: string;
}

function applyRows(
  deps: OrgRegistryReconcileDeps,
  rows: readonly RegistryRow[],
  cache: ReadonlyMap<string, MachineOrgEntry>,
): boolean {
  let changed = false;
  for (const row of rows) {
    const existing = cache.get(row.org_id);
    if (existing === undefined) {
      deps.store.upsert({
        orgId: row.org_id,
        name: row.name,
        description: '',
        role: row.role === 'worker' ? 'worker' : 'relay',
      });
      changed = true;
      continue;
    }
    if (existing.name !== row.name) {
      deps.store.upsert({ ...existing, name: row.name });
      changed = true;
    }
  }
  return changed;
}

function removeUnowned(
  deps: OrgRegistryReconcileDeps,
  cache: ReadonlyMap<string, MachineOrgEntry>,
  existingOrgIds: ReadonlySet<string>,
): boolean {
  let changed = false;
  for (const entry of cache.values()) {
    if (existingOrgIds.has(entry.orgId)) {
      continue;
    }
    deps.store.remove(entry.orgId);
    changed = true;
  }
  return changed;
}

export async function reconcileOrgRegistry(deps: OrgRegistryReconcileDeps): Promise<void> {
  const session = await deps.machine.openMachine();
  if (session.dialect !== 'postgres') {
    return;
  }
  const host = deps.machineConfig.get();
  const rows = await sql<RegistryRow>`
    SELECT n.org_id, n.role, o.name
    FROM nodes n
    JOIN orgs o ON o.id = n.org_id
    WHERE n.id = ${host.id}
    ORDER BY o.created_at, o.id
  `.execute(session.kysely);
  const existing = await sql<{ id: string }>`SELECT id FROM orgs`.execute(session.kysely);
  const cache = new Map(deps.store.list().map((entry) => [entry.orgId, entry]));
  const added = applyRows(deps, rows.rows, cache);
  const removed = removeUnowned(deps, cache, new Set(existing.rows.map((row) => row.id)));
  if (deps.store.getActive() === null) {
    const first = deps.store.list()[0];
    if (first !== undefined) {
      deps.store.setActive(first.orgId);
    }
  }
  if (added || removed) {
    deps.logger.info({ orgs: rows.rows.length }, 'org registry cache reconciled');
  }
}
