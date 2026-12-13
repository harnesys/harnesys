import { Injectable } from '@harnesys/brix';
import type { ModelConcurrencyPort } from 'harnesys';
import { ModelConcurrencyFactoryPort } from '../../domain/model-quota/model-concurrency-factory.port.ts';
import { SqliteModelConcurrencyFactory } from '../model-quota/model-concurrency-factory.adapter.ts';
import { PostgresModelConcurrencyFactory } from '../model-quota/postgres-model-concurrency.factory.adapter.ts';
import { PersistenceProvider } from './persistence-provider.ts';

@Injectable()
export class ModelConcurrencyFactorySelector extends ModelConcurrencyFactoryPort {
  constructor(
    private readonly sqlite: SqliteModelConcurrencyFactory,
    private readonly postgres: PostgresModelConcurrencyFactory,
    private readonly provider: PersistenceProvider,
  ) {
    super();
  }

  override forOrg(orgId: string): ModelConcurrencyPort {
    return this.provider.dialect === 'postgres'
      ? this.postgres.forOrg(orgId)
      : this.sqlite.forOrg(orgId);
  }
}
