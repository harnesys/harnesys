import { HEALTH_CHECK, Logger, Module } from '@harnesys/brix';
import { DeploymentStoragePort } from '../../domain/persistence/deployment-storage.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { bindOrgTransactions } from '../../domain/persistence/transaction-context.ts';
import { DeploymentStorageAdapter } from './deployment-storage.adapter.ts';
import {
  IdentityPersistenceProvider,
  MachinePersistenceProvider,
  PersistenceProvider,
} from './persistence-provider.ts';
import { PostgresPersistenceProvider } from './postgres/postgres-persistence-provider.ts';
import { SqlitePersistenceProvider } from './sqlite/sqlite-persistence-provider.ts';
import { StorageHealthCheck } from './storage-health-check.ts';
import { StorageModeBinding } from './storage-mode-binding.ts';
import { StorageSelection } from './storage-selection.ts';
import { OrgTransactionStore } from './transaction/org-transaction.store.ts';

@Module({
  global: true,
  providers: [
    StorageSelection,
    StorageModeBinding,
    SqlitePersistenceProvider,
    PostgresPersistenceProvider,
    {
      provide: DeploymentStoragePort,
      useClass: DeploymentStorageAdapter,
    },
    {
      provide: PersistenceProvider,
      useFactory: (
        selection: StorageSelection,
        sqlite: SqlitePersistenceProvider,
        postgres: PostgresPersistenceProvider,
      ) => selection.select<PersistenceProvider>(sqlite, postgres),
      inject: [StorageSelection, SqlitePersistenceProvider, PostgresPersistenceProvider],
    },
    {
      provide: IdentityPersistenceProvider,
      useFactory: (
        selection: StorageSelection,
        sqlite: SqlitePersistenceProvider,
        postgres: PostgresPersistenceProvider,
      ) => selection.select<IdentityPersistenceProvider>(sqlite, postgres),
      inject: [StorageSelection, SqlitePersistenceProvider, PostgresPersistenceProvider],
    },
    {
      provide: MachinePersistenceProvider,
      useFactory: (
        selection: StorageSelection,
        sqlite: SqlitePersistenceProvider,
        postgres: PostgresPersistenceProvider,
      ) => selection.select<MachinePersistenceProvider>(sqlite, postgres),
      inject: [StorageSelection, SqlitePersistenceProvider, PostgresPersistenceProvider],
    },
    {
      provide: OrgTransactionStore,
      useFactory: (provider: PersistenceProvider, logger: Logger) => {
        const store = new OrgTransactionStore(provider, logger);
        bindOrgTransactions(store);
        return store;
      },
      inject: [PersistenceProvider, Logger],
    },
    {
      provide: OrgTransactionPort,
      useFactory: (store: OrgTransactionStore) => store,
      inject: [OrgTransactionStore],
    },
    {
      provide: HEALTH_CHECK,
      useClass: StorageHealthCheck,
    },
  ],
  exports: [
    PersistenceProvider,
    IdentityPersistenceProvider,
    MachinePersistenceProvider,
    DeploymentStoragePort,
    OrgTransactionStore,
    OrgTransactionPort,
  ],
})
export class PersistenceModule {}
