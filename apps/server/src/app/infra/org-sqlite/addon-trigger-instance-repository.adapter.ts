import { Injectable } from '@harnesys/brix';
import type { TriggerFireLogEntry } from '@harnesys/contracts';
import type {
  TriggerFireCompletion,
  TriggerFireListFilter,
  TriggerFireRecordDetails,
  TriggerInstanceListFilter,
  TriggerInstancePatch,
  TriggerInstanceRow,
} from '../../domain/addons/ports/trigger-instance-repository.port.ts';
import { TriggerInstanceRepositoryPort } from '../../domain/addons/ports/trigger-instance-repository.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { AddonTriggerInstanceStore } from './addon-trigger-instance.store.ts';
import { readExecutorFor, writeExecutorFor } from './org-executor.ts';
import { orgIdOfTriggerInstanceKey } from './trigger-instance-key.ts';

@Injectable()
export class AddonTriggerInstanceRepositoryAdapter extends TriggerInstanceRepositoryPort {
  constructor(
    private readonly provider: PersistenceProvider,
    private readonly orgs: OrgMachineStore,
  ) {
    super();
  }

  override async list(
    orgId: string,
    addonId?: string,
    filter?: TriggerInstanceListFilter,
  ): Promise<TriggerInstanceRow[]> {
    const session = await this.provider.openOrg(orgId);
    return new AddonTriggerInstanceStore(readExecutorFor(orgId, session)).list(
      orgId,
      addonId,
      filter,
    );
  }

  override async find(orgId: string, instanceId: string): Promise<TriggerInstanceRow | null> {
    const session = await this.provider.openOrg(orgId);
    return new AddonTriggerInstanceStore(readExecutorFor(orgId, session)).find(orgId, instanceId);
  }

  override async findByClientKey(
    orgId: string,
    clientKey: string,
  ): Promise<TriggerInstanceRow | null> {
    const session = await this.provider.openOrg(orgId);
    return new AddonTriggerInstanceStore(readExecutorFor(orgId, session)).findByClientKey(
      orgId,
      clientKey,
    );
  }

  override async createOrFind(
    row: TriggerInstanceRow,
  ): Promise<{ row: TriggerInstanceRow; created: boolean }> {
    if (row.clientKey !== undefined) {
      const existing = await this.findByClientKey(row.orgId, row.clientKey);
      if (existing !== null) {
        return { row: existing, created: false };
      }
    }
    try {
      return { row: await this.create(row), created: true };
    } catch (error) {
      if (row.clientKey === undefined) {
        throw error;
      }
      const raced = await this.findByClientKey(row.orgId, row.clientKey);
      if (raced !== null) {
        return { row: raced, created: false };
      }
      throw error;
    }
  }

  override async create(row: TriggerInstanceRow): Promise<TriggerInstanceRow> {
    return await orgTransactions().runInTransaction(
      row.orgId,
      async () => {
        await this.provider.openOrg(row.orgId);
        return await new AddonTriggerInstanceStore(writeExecutorFor(row.orgId)).create(row);
      },
      'trigger instance create',
    );
  }

  override async update(
    orgId: string,
    instanceId: string,
    patch: TriggerInstancePatch,
  ): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await new AddonTriggerInstanceStore(writeExecutorFor(orgId)).update(
          orgId,
          instanceId,
          patch,
        );
      },
      'trigger instance update',
    );
  }

  override async claimOnce(
    orgId: string,
    instanceId: string,
    archivedAt: string,
  ): Promise<boolean> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        return await new AddonTriggerInstanceStore(writeExecutorFor(orgId)).claimOnce(
          orgId,
          instanceId,
          archivedAt,
        );
      },
      'trigger instance claim once',
    );
  }

  override async remove(orgId: string, instanceId: string): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await new AddonTriggerInstanceStore(writeExecutorFor(orgId)).remove(orgId, instanceId);
      },
      'trigger instance remove',
    );
  }

  override async removeAddon(orgId: string, addonId: string): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await new AddonTriggerInstanceStore(writeExecutorFor(orgId)).removeAddon(orgId, addonId);
      },
      'trigger instance remove addon',
    );
  }

  override async recordFire(
    instanceId: string,
    runKey: string,
    firedAt: number,
    details?: TriggerFireRecordDetails,
  ): Promise<boolean> {
    const orgId = orgIdOfTriggerInstanceKey(instanceId);
    if (!orgId) {
      return false;
    }
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        return await new AddonTriggerInstanceStore(writeExecutorFor(orgId)).recordFire(
          instanceId,
          runKey,
          firedAt,
          details,
        );
      },
      'trigger fire record',
    );
  }

  override async completeFire(completion: TriggerFireCompletion): Promise<void> {
    await orgTransactions().runInTransaction(
      completion.orgId,
      async () => {
        await this.provider.openOrg(completion.orgId);
        await new AddonTriggerInstanceStore(writeExecutorFor(completion.orgId)).completeFire(
          completion,
        );
      },
      'trigger fire complete',
    );
  }

  override async listFires(
    orgId: string,
    instanceId?: string,
    limit?: number,
    filter?: TriggerFireListFilter,
  ): Promise<TriggerFireLogEntry[]> {
    const session = await this.provider.openOrg(orgId);
    return new AddonTriggerInstanceStore(readExecutorFor(orgId, session)).listFires(
      orgId,
      instanceId,
      limit,
      filter,
    );
  }

  override async cleanupFires(olderThan: number): Promise<void> {
    for (const org of this.orgs.list()) {
      await orgTransactions().runInTransaction(
        org.orgId,
        async () => {
          await this.provider.openOrg(org.orgId);
          await new AddonTriggerInstanceStore(writeExecutorFor(org.orgId)).cleanupFires(
            org.orgId,
            olderThan,
          );
        },
        'trigger fire cleanup',
      );
    }
  }
}
