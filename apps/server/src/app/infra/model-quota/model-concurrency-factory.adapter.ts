import { Injectable } from '@harnesys/brix';
import type { ModelConcurrencyPort } from 'harnesys';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { ModelConcurrencyFactoryPort } from '../../domain/model-quota/model-concurrency-factory.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { registerOrgTeardownHook } from '../org-sqlite/org-sqlite-session.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { SqliteModelConcurrency } from './sqlite-model-concurrency.adapter.ts';

@Injectable()
export class SqliteModelConcurrencyFactory extends ModelConcurrencyFactoryPort {
  private readonly instances = new Map<string, SqliteModelConcurrency>();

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

  override forOrg(orgId: string): ModelConcurrencyPort {
    const existing = this.instances.get(orgId);
    if (existing !== undefined) {
      return existing;
    }
    const created = new SqliteModelConcurrency(orgId, this.provider, this.transactions);
    this.instances.set(orgId, created);
    return created;
  }
}
