import { Injectable } from '@harnesys/brix';
import type { ModelQuotaPort } from 'harnesys';
import { ModelQuotaFactoryPort } from '../../domain/model-quota/model-quota-factory.port.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { SqliteModelQuotaFactory } from './model-quota-factory.adapter.ts';
import { PostgresModelQuotaFactory } from './postgres-model-quota.factory.adapter.ts';

@Injectable()
export class ModelQuotaFactorySelector extends ModelQuotaFactoryPort {
  constructor(
    private readonly sqlite: SqliteModelQuotaFactory,
    private readonly postgres: PostgresModelQuotaFactory,
    private readonly provider: PersistenceProvider,
  ) {
    super();
  }

  override forOrg(orgId: string): ModelQuotaPort {
    return this.provider.dialect === 'postgres'
      ? this.postgres.forOrg(orgId)
      : this.sqlite.forOrg(orgId);
  }
}
