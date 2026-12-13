import { Module } from '@harnesys/brix';
import { ModelConcurrencyFactoryPort } from '../../domain/model-quota/model-concurrency-factory.port.ts';
import { ModelGateFactoryPort } from '../../domain/model-quota/model-gate.port.ts';
import { MachineHomeModule } from '../machine-home/machine-home.module.ts';
import { ModelConcurrencyFactorySelector } from '../persistence/model-concurrency.factory.selector.ts';
import { SqliteModelConcurrencyFactory } from './model-concurrency-factory.adapter.ts';
import { ModelGateFactory } from './model-gate.factory.adapter.ts';
import { PostgresModelConcurrencyFactory } from './postgres-model-concurrency.factory.adapter.ts';

@Module({
  global: true,
  imports: [MachineHomeModule],
  providers: [
    SqliteModelConcurrencyFactory,
    PostgresModelConcurrencyFactory,
    {
      provide: ModelConcurrencyFactoryPort,
      useClass: ModelConcurrencyFactorySelector,
    },
    {
      provide: ModelGateFactoryPort,
      useClass: ModelGateFactory,
    },
  ],
  exports: [ModelConcurrencyFactoryPort, ModelGateFactoryPort],
})
export class ModelConcurrencyModule {}
