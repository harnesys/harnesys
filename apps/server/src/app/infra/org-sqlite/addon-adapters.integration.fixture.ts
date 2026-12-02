import type { MachineOrgEntry } from '@harnesys/contracts';
import type { OrgAddonRow } from '../../domain/addons/ports/org-addon-repository.port.ts';
import type { TransportSessionRow } from '../../domain/addons/transport-session.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import type { PersistenceHarness } from '../persistence/org-persistence.fixture.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';

class TestOrgMachineStore extends OrgMachineStore {
  entries: MachineOrgEntry[] = [];
  list(): MachineOrgEntry[] {
    return this.entries;
  }
  upsert(entry: MachineOrgEntry): void {
    this.entries = [...this.entries.filter((item) => item.orgId !== entry.orgId), entry];
  }
  remove(orgId: string): void {
    this.entries = this.entries.filter((item) => item.orgId !== orgId);
  }
  getActive(): string | null {
    return null;
  }
  setActive(): void {}
  get(orgId: string): MachineOrgEntry | undefined {
    return this.entries.find((item) => item.orgId === orgId);
  }
}

export interface AdapterHarness {
  provider: PersistenceProvider;
  orgs: TestOrgMachineStore;
  transactions: OrgTransactionPort;
  close(): Promise<void>;
  cleanup(orgIds: readonly string[]): Promise<void>;
}

export function harnessOf(persistence: PersistenceHarness): AdapterHarness {
  const orgs = new TestOrgMachineStore();
  const transactions = new OrgTransactionStore(persistence.provider, new RecordingLogger());
  return {
    provider: persistence.provider,
    orgs,
    transactions,
    close: persistence.close,
    async cleanup(orgIds) {
      if (orgIds.length === 0) {
        return;
      }
      const session = await persistence.provider.openOrg(orgIds[0] ?? 'cleanup');
      const db = session.kysely;
      await db
        .deleteFrom('addon_trigger_fires')
        .where('org_id', 'in', [...orgIds])
        .execute();
      await db
        .deleteFrom('addon_trigger_script_runs')
        .where('org_id', 'in', [...orgIds])
        .execute();
      await db
        .deleteFrom('addon_trigger_pending_posts')
        .where('org_id', 'in', [...orgIds])
        .execute();
      await db
        .deleteFrom('addon_trigger_deferred_posts')
        .where('org_id', 'in', [...orgIds])
        .execute();
      await db
        .deleteFrom('addon_trigger_instances')
        .where('org_id', 'in', [...orgIds])
        .execute();
      await db
        .deleteFrom('addon_bindings')
        .where('org_id', 'in', [...orgIds])
        .execute();
      await db
        .deleteFrom('addon_job_state')
        .where('org_id', 'in', [...orgIds])
        .execute();
      await db
        .deleteFrom('addon_transport_sessions')
        .where('org_id', 'in', [...orgIds])
        .execute();
      await db
        .deleteFrom('addon_transport_outbound')
        .where('org_id', 'in', [...orgIds])
        .execute();
      await db
        .deleteFrom('addon_transport_bindings')
        .where('org_id', 'in', [...orgIds])
        .execute();
      await db
        .deleteFrom('addon_worker_leases')
        .where('org_id', 'in', [...orgIds])
        .execute();
      await db
        .deleteFrom('addon_config')
        .where('org_id', 'in', [...orgIds])
        .execute();
      await db
        .deleteFrom('org_addons')
        .where('org_id', 'in', [...orgIds])
        .execute();
    },
  };
}

export function orgAddon(orgId: string, addonId: string, version = '1.0.0'): OrgAddonRow {
  return {
    orgId,
    addonId,
    version,
    enabled: true,
    grantsJson: '[]',
    grantsDigest: 'digest',
    configJson: '{}',
    health: 'stopped',
    lastError: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

export function sessionRow(
  orgId: string,
  addonId: string,
  overrides: Partial<TransportSessionRow> = {},
) {
  return {
    orgId,
    addonId,
    provider: 'demo',
    externalChatId: 'chat',
    threadId: 'thread',
    runId: 'run',
    draft: '',
    lastSeq: 0,
    messageId: null,
    status: 'streaming' as const,
    askId: null,
    askOptionsJson: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}
