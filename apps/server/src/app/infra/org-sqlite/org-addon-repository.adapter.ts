import { Inject, Injectable, Logger } from '@harnesys/brix';
import type {
  OrgAddonHealth,
  OrgAddonRow,
} from '../../domain/addons/ports/org-addon-repository.port.ts';
import { OrgAddonRepositoryPort } from '../../domain/addons/ports/org-addon-repository.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { canLockRows } from '../persistence/org-sql.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { transactionExecutorOf } from '../persistence/transaction/active-org-transaction.ts';
import { OrgAddonStore } from './org-addon.store.ts';
import { readExecutorFor, writeExecutorFor } from './org-executor.ts';

@Injectable()
export class OrgAddonRepositoryAdapter extends OrgAddonRepositoryPort {
  private readonly log: Logger;

  constructor(
    private readonly provider: PersistenceProvider,
    private readonly orgs: OrgMachineStore,
    @Inject(Logger) logger: Logger,
  ) {
    super();
    this.log = logger.child('org-addons');
  }

  override async list(orgId: string): Promise<OrgAddonRow[]> {
    return this.withReader(orgId, (store) => store.list(orgId));
  }

  override async listAll(): Promise<OrgAddonRow[]> {
    const rows: OrgAddonRow[] = [];
    for (const org of this.orgs.list()) {
      try {
        rows.push(...(await this.withReader(org.orgId, (store) => store.listAll(org.orgId))));
      } catch (error) {
        this.log.warn({ orgId: org.orgId, error }, 'addon org skipped; org open failed');
      }
    }
    return rows;
  }

  override async find(orgId: string, addonId: string): Promise<OrgAddonRow | null> {
    return this.withReader(orgId, (store) => store.find(orgId, addonId));
  }

  override async findForUpdate(orgId: string, addonId: string): Promise<OrgAddonRow | null> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        const session = await this.provider.openOrg(orgId);
        const lock = canLockRows(session) && transactionExecutorOf(orgId) !== undefined;
        return await new OrgAddonStore(writeExecutorFor(orgId)).findForUpdate(orgId, addonId, lock);
      },
      'addon find for update',
    );
  }

  override async upsert(row: OrgAddonRow): Promise<void> {
    await this.withWriter(row.orgId, (store) => store.upsert(row));
  }

  override async setEnabled(orgId: string, addonId: string, enabled: boolean): Promise<void> {
    await this.withWriter(orgId, (store) => store.setEnabled(orgId, addonId, enabled));
  }

  override async updateGrants(
    orgId: string,
    addonId: string,
    grantsJson: string,
    grantsDigest: string,
  ): Promise<void> {
    await this.withWriter(orgId, (store) =>
      store.updateGrants(orgId, addonId, grantsJson, grantsDigest),
    );
  }

  override async updateConfig(orgId: string, addonId: string, configJson: string): Promise<void> {
    await this.withWriter(orgId, (store) => store.updateConfig(orgId, addonId, configJson));
  }

  override async updateHealth(
    orgId: string,
    addonId: string,
    health: OrgAddonHealth,
    lastError?: string | null,
  ): Promise<void> {
    await this.withWriter(orgId, (store) => store.updateHealth(orgId, addonId, health, lastError));
  }

  override async remove(orgId: string, addonId: string): Promise<void> {
    await this.withWriter(orgId, (store) => store.remove(orgId, addonId));
  }

  private async withReader<T>(orgId: string, fn: (store: OrgAddonStore) => Promise<T>): Promise<T> {
    const session = await this.provider.openOrg(orgId);
    return fn(new OrgAddonStore(readExecutorFor(orgId, session)));
  }

  private async withWriter<T>(orgId: string, fn: (store: OrgAddonStore) => Promise<T>): Promise<T> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        return await fn(new OrgAddonStore(writeExecutorFor(orgId)));
      },
      'addon write',
    );
  }
}
