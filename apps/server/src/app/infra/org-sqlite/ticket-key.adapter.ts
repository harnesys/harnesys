import { Injectable } from '@harnesys/brix';
import { mintOpaqueToken } from '../../application/identity/mint-token.ts';
import { TicketKeyStore } from '../../domain/identity/ticket-key-store.port.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { writeExecutorFor } from './org-executor.ts';
import { kyselyExecutorFor } from './org-sqlite-session.ts';

@Injectable()
export class TicketKeyStoreAdapter extends TicketKeyStore {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async get(orgId: string): Promise<string | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await kyselyExecutorFor(orgId, session)
      .selectFrom('org_ticket_keys')
      .select('key')
      .where('org_id', '=', orgId)
      .executeTakeFirst();
    return row?.key ?? null;
  }

  async ensure(orgId: string): Promise<string> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const key = mintOpaqueToken();
        const row = await writeExecutorFor(orgId)
          .insertInto('org_ticket_keys')
          .values({
            org_id: orgId,
            key,
            created_at: new Date().toISOString(),
            rotated_at: null,
          })
          .onConflict((conflict) =>
            conflict.column('org_id').doUpdateSet((eb) => ({
              key: eb.ref('org_ticket_keys.key'),
            })),
          )
          .returning('key')
          .executeTakeFirstOrThrow();
        return row.key;
      },
      'ticket key ensure',
    );
  }

  async rotate(orgId: string): Promise<string> {
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const now = new Date().toISOString();
        const key = mintOpaqueToken();
        await writeExecutorFor(orgId)
          .insertInto('org_ticket_keys')
          .values({
            org_id: orgId,
            key,
            created_at: now,
            rotated_at: null,
          })
          .onConflict((conflict) => conflict.column('org_id').doUpdateSet({ key, rotated_at: now }))
          .execute();
        return key;
      },
      'ticket key rotate',
    );
  }
}
