import { Logger, Module } from '@harnesys/brix';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { bindOrgTransactions } from '../../domain/persistence/transaction-context.ts';
import {
  IdentityPersistenceProvider,
  MachinePersistenceProvider,
  PersistenceProvider,
} from './persistence-provider.ts';
import { SqlitePersistenceProvider } from './sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from './transaction/org-transaction.store.ts';

@Module({
  global: true,
  providers: [
    SqlitePersistenceProvider,
    {
      provide: PersistenceProvider,
      useFactory: (provider: SqlitePersistenceProvider) => provider,
      inject: [SqlitePersistenceProvider],
    },
    {
      provide: IdentityPersistenceProvider,
      useFactory: (provider: SqlitePersistenceProvider) => provider,
      inject: [SqlitePersistenceProvider],
    },
    {
      provide: MachinePersistenceProvider,
      useFactory: (provider: SqlitePersistenceProvider) => provider,
      inject: [SqlitePersistenceProvider],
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
  ],
  exports: [
    PersistenceProvider,
    IdentityPersistenceProvider,
    MachinePersistenceProvider,
    OrgTransactionStore,
    OrgTransactionPort,
  ],
})
export class PersistenceModule {}
