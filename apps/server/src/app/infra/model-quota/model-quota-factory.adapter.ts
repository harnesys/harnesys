import { Injectable } from '@harnesys/brix';
import type { ModelQuotaPort } from 'harnesys';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { ModelQuotaFactoryPort } from '../../domain/model-quota/model-quota-factory.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { registerOrgTeardownHook } from '../org-sqlite/org-sqlite-session.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { SqliteModelQuota } from './sqlite-model-quota.adapter.ts';

@Injectable()
export class SqliteModelQuotaFactory extends ModelQuotaFactoryPort {
  private readonly instances = new Map<string, SqliteModelQuota>();

  constructor(
    private readonly layout: HostFsLayoutPort,
    private readonly provider: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
  ) {
    super();
    registerOrgTeardownHook(this.layout, {
      evict: (orgId) => {
        const instance = this.instances.get(orgId);
        instance?.dispose();
        this.instances.delete(orgId);
      },
    });
  }

  override forOrg(orgId: string): ModelQuotaPort {
    const existing = this.instances.get(orgId);
    if (existing !== undefined) {
      return existing;
    }
    const created = new SqliteModelQuota(orgId, this.provider, this.transactions);
    this.instances.set(orgId, created);
    return created;
  }
}
