import { Injectable } from '@harnesys/brix';
import type { AddonBindingRow } from '../../domain/addons/ports/binding-repository.port.ts';
import { BindingRepositoryPort } from '../../domain/addons/ports/binding-repository.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { AddonBindingStore } from './addon-binding.store.ts';
import { readExecutorFor, writeExecutorFor } from './org-executor.ts';

@Injectable()
export class AddonBindingRepositoryAdapter extends BindingRepositoryPort {
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
  ) {
    super();
  }

  override async list(orgId: string, addonId?: string): Promise<AddonBindingRow[]> {
    const session = await this.provider.openOrg(orgId);
    return new AddonBindingStore(readExecutorFor(orgId, session)).list(orgId, addonId);
  }

  override async accountsFor(
    orgId: string,
    addonId: string,
    connectionId: string,
  ): Promise<AddonBindingRow[]> {
    const session = await this.provider.openOrg(orgId);
    return new AddonBindingStore(readExecutorFor(orgId, session)).accountsFor(
      orgId,
      addonId,
      connectionId,
    );
  }

  override async byAccount(orgId: string, accountId: string): Promise<AddonBindingRow[]> {
    const session = await this.provider.openOrg(orgId);
    return new AddonBindingStore(readExecutorFor(orgId, session)).byAccount(orgId, accountId);
  }

  override async add(row: AddonBindingRow): Promise<void> {
    const session = await this.provider.openOrg(row.orgId);
    await new AddonBindingStore(writeExecutorFor(row.orgId, session)).add(row);
  }

  override async remove(
    orgId: string,
    addonId: string,
    connectionId: string,
    accountId: string,
  ): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    await new AddonBindingStore(writeExecutorFor(orgId, session)).remove(
      orgId,
      addonId,
      connectionId,
      accountId,
    );
  }

  override async setBindings(
    orgId: string,
    addonId: string,
    connectionId: string,
    accountIds: readonly string[],
  ): Promise<void> {
    await this.transactions.runInTransaction(orgId, async () => {
      const session = await this.provider.openOrg(orgId);
      await new AddonBindingStore(writeExecutorFor(orgId, session)).setBindings(
        orgId,
        addonId,
        connectionId,
        accountIds,
      );
    });
  }

  override async removeAddon(orgId: string, addonId: string): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    await new AddonBindingStore(writeExecutorFor(orgId, session)).removeAddon(orgId, addonId);
  }
}
