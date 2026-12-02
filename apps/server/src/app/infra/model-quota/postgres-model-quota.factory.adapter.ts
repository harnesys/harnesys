import { Injectable } from '@harnesys/brix';
import type { ModelQuotaPort } from 'harnesys';
import { ModelQuotaFactoryPort } from '../../domain/model-quota/model-quota-factory.port.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { PostgresModelQuota } from './postgres-model-quota.adapter.ts';

@Injectable()
export class PostgresModelQuotaFactory extends ModelQuotaFactoryPort {
  private readonly instances = new Map<string, PostgresModelQuota>();

  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  override forOrg(orgId: string): ModelQuotaPort {
    const existing = this.instances.get(orgId);
    if (existing !== undefined) {
      return existing;
    }
    const created = new PostgresModelQuota(orgId, this.provider);
    this.instances.set(orgId, created);
    return created;
  }
}
