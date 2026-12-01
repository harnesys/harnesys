import { Module } from '@harnesys/brix';
import { bindOrgTransactions } from '../../domain/persistence/transaction-context.ts';
import { PersistenceProvider } from './persistence-provider.ts';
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
      provide: OrgTransactionStore,
      useFactory: (provider: PersistenceProvider) => {
        const store = new OrgTransactionStore(provider);
        bindOrgTransactions(store);
        return store;
      },
      inject: [PersistenceProvider],
    },
  ],
  exports: [PersistenceProvider, OrgTransactionStore],
})
export class PersistenceModule {}
