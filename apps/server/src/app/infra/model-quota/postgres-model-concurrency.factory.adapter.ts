import { Injectable } from '@harnesys/brix';
import type { ModelConcurrencyPort } from 'harnesys';
import { ModelConcurrencyFactoryPort } from '../../domain/model-quota/model-concurrency-factory.port.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { PostgresModelConcurrency } from './postgres-model-concurrency.adapter.ts';

@Injectable()
export class PostgresModelConcurrencyFactory extends ModelConcurrencyFactoryPort {
  private readonly instances = new Map<string, PostgresModelConcurrency>();

  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  override forOrg(orgId: string): ModelConcurrencyPort {
    const existing = this.instances.get(orgId);
    if (existing !== undefined) {
      return existing;
    }
    const created = new PostgresModelConcurrency(orgId, this.provider);
    this.instances.set(orgId, created);
    return created;
  }
}
