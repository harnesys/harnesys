import { Module } from '@harnesys/brix';
import { ModelQuotaFactoryPort } from '../../domain/model-quota/model-quota-factory.port.ts';
import { MachineHomeModule } from '../machine-home/machine-home.module.ts';
import { ModelQuotaFactorySelector } from '../persistence/model-quota.factory.selector.ts';
import { SqliteModelQuotaFactory } from './model-quota-factory.adapter.ts';
import { PostgresModelQuotaFactory } from './postgres-model-quota.factory.adapter.ts';

@Module({
  global: true,
  imports: [MachineHomeModule],
  providers: [
    SqliteModelQuotaFactory,
    PostgresModelQuotaFactory,
    {
      provide: ModelQuotaFactoryPort,
      useClass: ModelQuotaFactorySelector,
    },
  ],
  exports: [ModelQuotaFactoryPort],
})
export class ModelQuotaModule {}
