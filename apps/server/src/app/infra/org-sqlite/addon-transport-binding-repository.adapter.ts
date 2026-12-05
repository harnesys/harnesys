import { Injectable } from '@harnesys/brix';
import type { AddonTransportBindingRow } from '../../domain/addons/ports/transport-binding-repository.port.ts';
import { AddonTransportBindingRepositoryPort } from '../../domain/addons/ports/transport-binding-repository.port.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { AddonTransportBindingStore } from './addon-transport-binding.store.ts';
import { readExecutorFor, writeExecutorFor } from './org-executor.ts';

@Injectable()
export class AddonTransportBindingRepositoryAdapter extends AddonTransportBindingRepositoryPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  override async find(
    orgId: string,
    addonId: string,
    provider: string,
    externalChatId: string,
  ): Promise<AddonTransportBindingRow | null> {
    const session = await this.provider.openOrg(orgId);
    return new AddonTransportBindingStore(readExecutorFor(orgId, session)).find(
      orgId,
      addonId,
      provider,
      externalChatId,
    );
  }

  override async findByThread(
    orgId: string,
    threadId: string,
  ): Promise<AddonTransportBindingRow[]> {
    const session = await this.provider.openOrg(orgId);
    return new AddonTransportBindingStore(readExecutorFor(orgId, session)).findByThread(
      orgId,
      threadId,
    );
  }

  override async listByAddon(orgId: string, addonId: string): Promise<AddonTransportBindingRow[]> {
    const session = await this.provider.openOrg(orgId);
    return new AddonTransportBindingStore(readExecutorFor(orgId, session)).listByAddon(
      orgId,
      addonId,
    );
  }

  override async add(row: AddonTransportBindingRow): Promise<void> {
    await orgTransactions().runInTransaction(
      row.orgId,
      async () => {
        await this.provider.openOrg(row.orgId);
        await new AddonTransportBindingStore(writeExecutorFor(row.orgId)).add(row);
      },
      'transport binding add',
    );
  }

  override async remove(
    orgId: string,
    addonId: string,
    provider: string,
    externalChatId: string,
  ): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await new AddonTransportBindingStore(writeExecutorFor(orgId)).remove(
          orgId,
          addonId,
          provider,
          externalChatId,
        );
      },
      'transport binding remove',
    );
  }

  override async removeAddon(orgId: string, addonId: string): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await new AddonTransportBindingStore(writeExecutorFor(orgId)).removeAddon(orgId, addonId);
      },
      'transport binding remove addon',
    );
  }
}
