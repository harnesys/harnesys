import { Injectable } from '@harnesys/brix';
import type { TriggerFireLogEntry } from '@harnesys/contracts';
import type {
  TriggerFireCompletion,
  TriggerInstancePatch,
  TriggerInstanceRow,
} from '../../domain/addons/ports/trigger-instance-repository.port.ts';
import { TriggerInstanceRepositoryPort } from '../../domain/addons/ports/trigger-instance-repository.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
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

  override async list(orgId: string, addonId?: string): Promise<TriggerInstanceRow[]> {
    const session = await this.provider.openOrg(orgId);
    return new AddonTriggerInstanceStore(readExecutorFor(orgId, session)).list(orgId, addonId);
  }

  override async find(orgId: string, instanceId: string): Promise<TriggerInstanceRow | null> {
    const session = await this.provider.openOrg(orgId);
    return new AddonTriggerInstanceStore(readExecutorFor(orgId, session)).find(orgId, instanceId);
  }

  override async create(row: TriggerInstanceRow): Promise<TriggerInstanceRow> {
    const session = await this.provider.openOrg(row.orgId);
    return new AddonTriggerInstanceStore(writeExecutorFor(row.orgId, session)).create(row);
  }

  override async update(
    orgId: string,
    instanceId: string,
    patch: TriggerInstancePatch,
  ): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    await new AddonTriggerInstanceStore(writeExecutorFor(orgId, session)).update(
      orgId,
      instanceId,
      patch,
    );
  }

  override async remove(orgId: string, instanceId: string): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    await new AddonTriggerInstanceStore(writeExecutorFor(orgId, session)).remove(orgId, instanceId);
  }

  override async removeAddon(orgId: string, addonId: string): Promise<void> {
    const session = await this.provider.openOrg(orgId);
    await new AddonTriggerInstanceStore(writeExecutorFor(orgId, session)).removeAddon(
      orgId,
      addonId,
    );
  }

  override async recordFire(instanceId: string, runKey: string, firedAt: number): Promise<boolean> {
    const orgId = orgIdOfTriggerInstanceKey(instanceId);
    if (!orgId) {
      return false;
    }
    const session = await this.provider.openOrg(orgId);
    return new AddonTriggerInstanceStore(writeExecutorFor(orgId, session)).recordFire(
      instanceId,
      runKey,
      firedAt,
    );
  }

  override async completeFire(completion: TriggerFireCompletion): Promise<void> {
    const session = await this.provider.openOrg(completion.orgId);
    await new AddonTriggerInstanceStore(writeExecutorFor(completion.orgId, session)).completeFire(
      completion,
    );
  }

  override async listFires(
    orgId: string,
    instanceId?: string,
    limit?: number,
  ): Promise<TriggerFireLogEntry[]> {
    const session = await this.provider.openOrg(orgId);
    return new AddonTriggerInstanceStore(readExecutorFor(orgId, session)).listFires(
      orgId,
      instanceId,
      limit,
    );
  }

  override async cleanupFires(olderThan: number): Promise<void> {
    for (const org of this.orgs.list()) {
      const session = await this.provider.openOrg(org.orgId);
      await new AddonTriggerInstanceStore(writeExecutorFor(org.orgId, session)).cleanupFires(
        org.orgId,
        olderThan,
      );
    }
  }
}
