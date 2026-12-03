import { Injectable } from '@harnesys/brix';
import { OwnerInitStore } from '../../domain/identity/owner-init-store.port.ts';
import { IdentityPersistenceProvider } from '../persistence/persistence-provider.ts';
import { withIdentityExecutor } from '../persistence/transaction/identity-transaction.store.ts';

const OWNER_SINGLETON = 'owner';

@Injectable()
export class OwnerInitStoreAdapter extends OwnerInitStore {
  constructor(private readonly identity: IdentityPersistenceProvider) {
    super();
  }

  async claim(userId: string): Promise<boolean> {
    return withIdentityExecutor(this.identity, async (executor) => {
      const claimed = await executor
        .insertInto('identity_singleton')
        .values({ name: OWNER_SINGLETON, value: userId })
        .onConflict((conflict) => conflict.column('name').doNothing())
        .returning('name')
        .executeTakeFirst();
      return claimed !== undefined;
    });
  }
}
