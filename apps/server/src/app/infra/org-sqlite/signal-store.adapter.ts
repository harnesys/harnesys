import { Injectable } from '@harnesys/brix';
import { SignalStorePort } from 'harnesys';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { writeExecutorFor } from './org-executor.ts';
import { kyselyExecutorFor } from './org-sqlite-session.ts';

@Injectable()
export class SignalStoreAdapter extends SignalStorePort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async recordFire(orgId: string, key: string): Promise<void> {
    const firedAt = new Date().toISOString();
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .insertInto('signals')
          .values({ org_id: orgId, key, fired_at: firedAt })
          .onConflict((conflict) =>
            conflict.columns(['org_id', 'key']).doUpdateSet({ fired_at: firedAt }),
          )
          .execute();
      },
      'signal append',
    );
  }

  async isFired(orgId: string, key: string): Promise<boolean> {
    const session = await this.provider.openOrg(orgId);
    const row = await kyselyExecutorFor(orgId, session)
      .selectFrom('signals')
      .select('key')
      .where('org_id', '=', orgId)
      .where('key', '=', key)
      .limit(1)
      .executeTakeFirst();
    return row !== undefined;
  }
}
